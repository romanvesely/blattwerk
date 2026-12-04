// Inline tokenizer with source positions.
//
// It follows the same rules and rule order as markdown-it's inline parser, so the
// HTML built from its spans matches markdown-it (checked by test/inline-diff.test.ts),
// but instead of an HTML token stream it returns a tree of spans that know where
// their markup and content sit in the text block. Plain text is everything
// between spans and is not listed.

import { decodeHTMLStrict } from 'entities'
import { md } from './md'
import { mathOptions, prefs } from './nodes/options'
import { dollarClose } from './nodes/math-rule'
import { emojiChar, isEmojiNameChar } from './emoji-names'

const { isSpace, isWhiteSpace, isMdAsciiPunct, isPunctCharCode, normalizeReference, isValidEntityCode, fromCodePoint } =
  md.utils
const { parseLinkDestination, parseLinkTitle } = md.helpers

/** Typographic quotes as link title delimiters (option "read as ASCII"): opener -> closer. */
const UNICODE_TITLE: Record<string, string> = { '“': '”', '‘': '’', '„': '“', '‚': '‘', '«': '»', '»': '«' }

/** Link title, with typographic quotes too when the option is on. */
function linkTitle(src: string, pos: number, max: number): { ok: boolean; pos: number; str: string } {
  const close = prefs.markdown.unicodePunctuation ? UNICODE_TITLE[src[pos]] : undefined
  if (close) {
    const end = src.indexOf(close, pos + 1)
    if (end >= 0 && end < max) return { ok: true, pos: end + 1, str: src.slice(pos + 1, end) }
  }
  return parseLinkTitle(src, pos, max)
}

export type InlineKind =
  | 'strong' | 'em' | 'strike' | 'code' | 'link' | 'image' | 'autolink'
  | 'escape' | 'entity' | 'html' | 'hardbreak' | 'softbreak'
  | 'math'
  | 'emoji'
  | 'sub' | 'sup' | 'mark' | 'url'

export interface InlineSpan {
  kind: InlineKind
  /** whole span */
  from: number
  to: number
  /** opening markup (`**`, `[`, `` ` ``, `\`) - for atomic kinds (entity, html, breaks) the whole span */
  open: [number, number]
  /** closing markup (`**`, `](url)`, `` ` ``); empty range at `to` for atomic kinds */
  close: [number, number]
  /** spans inside the content range [open[1], close[0]) */
  children: InlineSpan[]
  href?: string
  title?: string
  /** reference label (normalized) for reference links/images */
  label?: string
  /** decoded text: escape, entity, code content, autolink text, TeX of a formula, emoji character */
  text?: string
}

export type Refs = Record<string, { href: string; title: string }>

interface Tok {
  type: 'text' | 'delim' | 'span'
  from: number
  to: number
  span?: InlineSpan
}

interface Delim {
  marker: number
  length: number
  tok: number
  obj: Tok
  end: number
  open: boolean
  close: boolean
}

interface Pair {
  span: InlineSpan
  openToks: Tok[]
  closeToks: Tok[]
}

type Role = { kind: 'open' | 'close' | 'markup'; pair: Pair }

class Level {
  toks: Tok[] = []
  delims: Delim[] = []
}

class State {
  pos: number
  posMax: number
  /** end of the last pushed token = start of pending text */
  last: number
  level = new Level()
  cache = new Map<number, number>()
  backticks: Record<number, number> | null = null
  skipHtmlSpecial = false

  constructor(
    readonly src: string,
    readonly base: number,
    readonly end: number,
    readonly refs: Refs | undefined,
  ) {
    this.pos = base
    this.posMax = end
    this.last = base
  }

  flush(upTo: number) {
    if (upTo > this.last) this.level.toks.push({ type: 'text', from: this.last, to: upTo })
    this.last = Math.max(this.last, upTo)
  }

  push(tok: Tok) {
    this.flush(tok.from)
    this.level.toks.push(tok)
    this.last = tok.to
    return this.level.toks.length - 1
  }

  leaf(kind: InlineKind, from: number, to: number, extra: Partial<InlineSpan> = {}) {
    const span: InlineSpan = { kind, from, to, open: [from, to], close: [to, to], children: [], ...extra }
    this.push({ type: 'span', from, to, span })
  }

  code(i: number): number {
    return i < this.end ? this.src.charCodeAt(i) : NaN
  }

  scanDelims(start: number, canSplitWord: boolean) {
    const src = this.src
    const max = this.posMax
    const marker = src.charCodeAt(start)
    let lastChar: number
    if (start === this.base) lastChar = 0x20
    else if (start === this.base + 1) {
      lastChar = src.charCodeAt(start - 1)
      if ((lastChar & 0xf800) === 0xd800) lastChar = 0xfffd
    } else {
      lastChar = src.charCodeAt(start - 1)
      if ((lastChar & 0xfc00) === 0xdc00) {
        const high = src.charCodeAt(start - 2)
        lastChar = (high & 0xfc00) === 0xd800 ? 0x10000 + ((high - 0xd800) << 10) + (lastChar - 0xdc00) : 0xfffd
      } else if ((lastChar & 0xfc00) === 0xd800) lastChar = 0xfffd
    }
    let pos = start
    while (pos < max && src.charCodeAt(pos) === marker) pos++
    const count = pos - start
    let nextChar = pos < max ? src.charCodeAt(pos) : 0x20
    if ((nextChar & 0xfc00) === 0xd800) {
      const low = src.charCodeAt(pos + 1)
      nextChar = (low & 0xfc00) === 0xdc00 ? 0x10000 + ((nextChar - 0xd800) << 10) + (low - 0xdc00) : 0xfffd
    } else if ((nextChar & 0xfc00) === 0xdc00) nextChar = 0xfffd
    const lastPunct = isMdAsciiPunct(lastChar) || isPunctCharCode(lastChar)
    const nextPunct = isMdAsciiPunct(nextChar) || isPunctCharCode(nextChar)
    const lastWs = isWhiteSpace(lastChar)
    const nextWs = isWhiteSpace(nextChar)
    const left = !nextWs && (!nextPunct || lastWs || lastPunct)
    const right = !lastWs && (!lastPunct || nextWs || nextPunct)
    return {
      canOpen: left && (canSplitWord || !right || lastPunct),
      canClose: right && (canSplitWord || !left || nextPunct),
      length: count,
    }
  }
}

type Rule = (s: State, silent: boolean) => boolean

// ---------- rules ----------

const TERMINATORS = new Set([10, 33, 35, 36, 37, 38, 42, 43, 45, 58, 60, 61, 62, 64, 91, 92, 93, 94, 95, 96, 123, 125, 126])

const text: Rule = (s) => {
  let pos = s.pos
  while (pos < s.posMax && !TERMINATORS.has(s.src.charCodeAt(pos))) pos++
  if (pos === s.pos) return false
  s.pos = pos
  return true
}

const newline: Rule = (s, silent) => {
  let pos = s.pos
  if (s.src.charCodeAt(pos) !== 10) return false
  if (!silent) {
    let spaces = 0
    while (pos - spaces - 1 >= s.last && s.src.charCodeAt(pos - spaces - 1) === 0x20) spaces++
    const hard = spaces >= 2
    const from = pos - (hard ? spaces : Math.min(spaces, 1))
    pos++
    while (pos < s.posMax && isSpace(s.src.charCodeAt(pos))) pos++
    s.leaf(hard ? 'hardbreak' : 'softbreak', from, pos)
  } else {
    pos++
    while (pos < s.posMax && isSpace(s.src.charCodeAt(pos))) pos++
  }
  s.pos = pos
  return true
}

const ESCAPABLE = new Set('\\!"#$%&\'()*+,./:;<=>?@[]^_`{|}~-'.split('').map((c) => c.charCodeAt(0)))

const escape: Rule = (s, silent) => {
  const start = s.pos
  let pos = start
  if (s.src.charCodeAt(pos) !== 0x5c) return false
  pos++
  if (pos >= s.posMax) return false
  const ch = s.src.charCodeAt(pos)
  if (ch === 10) {
    pos++
    while (pos < s.posMax && isSpace(s.src.charCodeAt(pos))) pos++
    if (!silent) s.leaf('hardbreak', start, pos)
    s.pos = pos
    return true
  }
  if (ch === 0x20) {
    if (!silent) s.leaf('escape', start, pos, { open: [start, start + 1], text: '\\' })
    s.pos = pos
    return true
  }
  let str = s.src[pos]
  if (ch >= 0xd800 && ch <= 0xdbff && pos + 1 < s.posMax) {
    const ch2 = s.src.charCodeAt(pos + 1)
    if (ch2 >= 0xdc00 && ch2 <= 0xdfff) {
      str += s.src[pos + 1]
      pos++
    }
  }
  if (!silent) s.leaf('escape', start, pos + 1, { open: [start, start + 1], text: ESCAPABLE.has(ch) ? str : '\\' + str })
  s.pos = pos + 1
  return true
}

function lastRuns(s: State): Record<number, number> {
  const runs: Record<number, number> = {}
  let pos = s.base
  while ((pos = s.src.indexOf('`', pos)) !== -1 && pos < s.end) {
    const start = pos
    while (pos < s.end && s.src.charCodeAt(++pos) === 0x60);
    runs[pos - start] = start
  }
  return runs
}

const backtick: Rule = (s, silent) => {
  const start = s.pos
  if (s.src.charCodeAt(start) !== 0x60) return false
  const max = s.posMax
  let pos = start + 1
  while (pos < max && s.src.charCodeAt(pos) === 0x60) pos++
  const len = pos - start
  s.backticks ??= lastRuns(s)
  if ((s.backticks[len] ?? -1) >= pos) {
    let matchEnd = pos
    let matchStart: number
    while ((matchStart = s.src.indexOf('`', matchEnd)) !== -1 && matchStart < max) {
      matchEnd = matchStart + 1
      while (matchEnd < s.end && s.src.charCodeAt(matchEnd) === 0x60) matchEnd++
      if (matchEnd > max) break
      if (matchEnd - matchStart === len) {
        if (!silent) {
          let content = s.src.slice(pos, matchStart).replace(/\n/g, ' ')
          if (content.startsWith(' ') && content.endsWith(' ') && /[^ ]/.test(content)) content = content.slice(1, -1)
          const span: InlineSpan = {
            kind: 'code', from: start, to: matchEnd, open: [start, pos], close: [matchStart, matchEnd],
            children: [], text: content,
          }
          s.push({ type: 'span', from: start, to: matchEnd, span })
        }
        s.pos = matchEnd
        return true
      }
    }
  }
  s.pos = pos
  return true
}

/** `~~` (strikethrough) and, when switched on, `==` (highlight, like markdown-it-mark). */
const strikethrough: Rule = (s, silent) => {
  if (silent) return false
  const start = s.pos
  const marker = s.src.charCodeAt(start)
  if (marker !== 0x7e && !(marker === 0x3d && prefs.markdown.highlight)) return false
  const scanned = s.scanDelims(start, true)
  let len = scanned.length
  if (len < 2) return false
  let at = start
  if (len % 2) {
    s.push({ type: 'text', from: at, to: at + 1 })
    at++
    len--
  }
  for (let i = 0; i < len; i += 2) {
    const tok: Tok = { type: 'delim', from: at, to: at + 2 }
    const idx = s.push(tok)
    s.level.delims.push({ marker, length: 0, tok: idx, obj: tok, end: -1, open: scanned.canOpen, close: scanned.canClose })
    at += 2
  }
  s.pos = start + scanned.length
  return true
}

const emphasis: Rule = (s, silent) => {
  if (silent) return false
  const start = s.pos
  const marker = s.src.charCodeAt(start)
  if (marker !== 0x5f && marker !== 0x2a) return false
  const scanned = s.scanDelims(start, marker === 0x2a)
  for (let i = 0; i < scanned.length; i++) {
    const tok: Tok = { type: 'delim', from: start + i, to: start + i + 1 }
    const idx = s.push(tok)
    s.level.delims.push({
      marker, length: scanned.length, tok: idx, obj: tok, end: -1, open: scanned.canOpen, close: scanned.canClose,
    })
  }
  s.pos = start + scanned.length
  return true
}

function parseLinkLabel(s: State, start: number, disableNested: boolean): number {
  const max = s.posMax
  const oldPos = s.pos
  s.pos = start + 1
  let level = 1
  let found = false
  while (s.pos < max) {
    const marker = s.src.charCodeAt(s.pos)
    if (marker === 0x5d) {
      level--
      if (level === 0) {
        found = true
        break
      }
    }
    const prevPos = s.pos
    skipToken(s)
    if (marker === 0x5b) {
      if (prevPos === s.pos - 1) level++
      else if (disableNested) {
        s.pos = oldPos
        return -1
      }
    }
  }
  const end = found ? s.pos : -1
  s.pos = oldPos
  return end
}

function skipWs(s: State, pos: number): number {
  for (; pos < s.posMax; pos++) {
    const c = s.src.charCodeAt(pos)
    if (!isSpace(c) && c !== 10) break
  }
  return pos
}

interface Target {
  href: string
  title: string
  label?: string
  pos: number
}

/** Parse what follows `]`: inline destination or reference. null = no link. */
function parseTarget(s: State, labelStart: number, labelEnd: number, isImage: boolean): Target | null | 'fail' {
  const max = s.posMax
  let pos = labelEnd + 1
  let href = ''
  let title = ''
  let parseReference = true
  if (pos < max && s.src.charCodeAt(pos) === 0x28) {
    parseReference = false
    pos = skipWs(s, pos + 1)
    if (pos >= max) return null
    let start = pos
    let res = parseLinkDestination(s.src, pos, s.posMax)
    if (res.ok) {
      href = md.normalizeLink(res.str)
      if (md.validateLink(href)) pos = res.pos
      else href = ''
      if (!isImage) start = pos
    }
    if (isImage) start = pos
    pos = skipWs(s, pos)
    const t = linkTitle(s.src, pos, s.posMax)
    if (pos < max && start !== pos && t.ok) {
      title = t.str
      pos = skipWs(s, t.pos)
    }
    if (pos >= max || s.src.charCodeAt(pos) !== 0x29) {
      if (isImage) return 'fail'
      parseReference = true
    }
    pos++
  }
  if (!parseReference) return { href, title, pos }
  if (s.refs === undefined) return null
  let label: string | undefined
  if (pos < max && s.src.charCodeAt(pos) === 0x5b) {
    const start = pos + 1
    pos = parseLinkLabel(s, pos, false)
    if (pos >= 0) label = s.src.slice(start, pos++)
    else pos = labelEnd + 1
  } else pos = labelEnd + 1
  if (!label) label = s.src.slice(labelStart, labelEnd)
  label = normalizeReference(label)
  const ref = s.refs[label]
  if (!ref) return 'fail'
  return { href: ref.href, title: ref.title, label, pos }
}

const link: Rule = (s, silent) => {
  if (s.src.charCodeAt(s.pos) !== 0x5b) return false
  const oldPos = s.pos
  const max = s.posMax
  const labelStart = s.pos + 1
  const labelEnd = parseLinkLabel(s, s.pos, true)
  if (labelEnd < 0) return false
  const t = parseTarget(s, labelStart, labelEnd, false)
  if (t === null) return false
  if (t === 'fail') {
    s.pos = oldPos
    return false
  }
  if (!silent) {
    s.flush(oldPos)
    const children = nested(s, labelStart, labelEnd)
    const span: InlineSpan = {
      kind: 'link', from: oldPos, to: t.pos, open: [oldPos, labelStart], close: [labelEnd, t.pos], children,
      href: t.href, ...(t.title ? { title: t.title } : {}), ...(t.label ? { label: t.label } : {}),
    }
    s.push({ type: 'span', from: oldPos, to: t.pos, span })
  }
  s.pos = t.pos
  s.posMax = max
  return true
}

const image: Rule = (s, silent) => {
  const oldPos = s.pos
  const max = s.posMax
  if (s.src.charCodeAt(s.pos) !== 0x21) return false
  if (s.src.charCodeAt(s.pos + 1) !== 0x5b) return false
  const labelStart = s.pos + 2
  const labelEnd = parseLinkLabel(s, s.pos + 1, false)
  if (labelEnd < 0) return false
  const t = parseTarget(s, labelStart, labelEnd, true)
  if (t === null) return false
  if (t === 'fail') {
    s.pos = oldPos
    return false
  }
  if (!silent) {
    // the label is parsed as a fresh inline run, like a separate document
    const children = parseInline(s.src, labelStart, labelEnd, s.refs)
    const span: InlineSpan = {
      kind: 'image', from: oldPos, to: t.pos, open: [oldPos, labelStart], close: [labelEnd, t.pos], children,
      href: t.href, ...(t.title ? { title: t.title } : {}), ...(t.label ? { label: t.label } : {}),
    }
    s.push({ type: 'span', from: oldPos, to: t.pos, span })
  }
  s.pos = t.pos
  s.posMax = max
  return true
}

const EMAIL_RE =
  /^([a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*)$/
const AUTOLINK_RE = /^([a-zA-Z][a-zA-Z0-9+.-]{1,31}):([^<>\x00-\x20]*)$/

const autolink: Rule = (s, silent) => {
  let pos = s.pos
  if (s.src.charCodeAt(pos) !== 0x3c) return false
  const start = pos
  const max = s.posMax
  for (;;) {
    if (++pos >= max) return false
    const ch = s.src.charCodeAt(pos)
    if (ch === 0x3c) return false
    if (ch === 0x3e) break
  }
  const url = s.src.slice(start + 1, pos)
  let full: string
  if (AUTOLINK_RE.test(url)) full = md.normalizeLink(url)
  else if (EMAIL_RE.test(url)) full = md.normalizeLink('mailto:' + url)
  else return false
  if (!md.validateLink(full)) return false
  const end = pos + 1
  if (!silent) {
    const span: InlineSpan = {
      kind: 'autolink', from: start, to: end, open: [start, start + 1], close: [pos, end], children: [],
      href: full, text: md.normalizeLinkText(url),
    }
    s.push({ type: 'span', from: start, to: end, span })
  }
  s.pos = end
  return true
}

const ATTR_NAME = '[a-zA-Z_:][a-zA-Z0-9:._-]*'
const ATTR_VALUE = `(?:[^"'=<>\`\\x00-\\x20]+|'[^']*'|"[^"]*")`
const OPEN_TAG = `<[A-Za-z][A-Za-z0-9\\-]*(?:\\s+${ATTR_NAME}(?:\\s*=\\s*${ATTR_VALUE})?)*\\s*\\/?>`
const CLOSE_TAG = '<\\/[A-Za-z][A-Za-z0-9\\-]*\\s*>'
const TAG_RE = new RegExp(`^(?:${OPEN_TAG}|${CLOSE_TAG})`)

const isLetter = (c: number) => {
  const lc = c | 0x20
  return lc >= 0x61 && lc <= 0x7a
}

function scanSpecial(s: State, pos: number): number {
  const src = s.src
  let start: number
  let terminator: string
  if (src.startsWith('<!--', pos)) {
    if (src.startsWith('>', pos + 4)) return pos + 5
    if (src.startsWith('->', pos + 4)) return pos + 6
    start = pos + 4
    terminator = '-->'
  } else if (src.startsWith('<![CDATA[', pos)) {
    start = pos + 9
    terminator = ']]>'
  } else if (src.charCodeAt(pos + 1) === 0x3f) {
    start = pos + 2
    terminator = '?>'
  } else if (isLetter(s.code(pos + 2))) {
    start = pos + 3
    terminator = '>'
  } else return -1
  if (s.skipHtmlSpecial) return -1
  const end = src.indexOf(terminator, start)
  if (end < 0 || end + terminator.length > s.end) {
    s.skipHtmlSpecial = true
    return -1
  }
  return end + terminator.length
}

const htmlInline: Rule = (s, silent) => {
  const pos = s.pos
  if (s.src.charCodeAt(pos) !== 0x3c || pos + 2 >= s.posMax) return false
  const ch = s.src.charCodeAt(pos + 1)
  let end: number
  if (ch === 0x21 || ch === 0x3f) end = scanSpecial(s, pos)
  else if (ch === 0x2f || isLetter(ch)) {
    const m = s.src.slice(pos, s.end).match(TAG_RE)
    end = m ? pos + m[0].length : -1
  } else return false
  if (end < 0) return false
  if (!silent) s.leaf('html', pos, end)
  s.pos = end
  return true
}

const DIGITAL_RE = /^&#((?:x[a-f0-9]{1,6}|[0-9]{1,7}));/i
const NAMED_RE = /^&([a-z][a-z0-9]{1,31});/i

const entity: Rule = (s, silent) => {
  const pos = s.pos
  if (s.src.charCodeAt(pos) !== 0x26) return false
  if (pos + 1 >= s.posMax) return false
  const rest = s.src.slice(pos, s.end)
  if (s.src.charCodeAt(pos + 1) === 0x23) {
    const m = rest.match(DIGITAL_RE)
    if (!m) return false
    if (!silent) {
      const code = m[1][0].toLowerCase() === 'x' ? parseInt(m[1].slice(1), 16) : parseInt(m[1], 10)
      s.leaf('entity', pos, pos + m[0].length, { text: fromCodePoint(isValidEntityCode(code) ? code : 0xfffd) })
    }
    s.pos += m[0].length
    return true
  }
  const m = rest.match(NAMED_RE)
  if (!m) return false
  const decoded = decodeHTMLStrict(m[0])
  if (decoded === m[0]) return false
  if (!silent) s.leaf('entity', pos, pos + m[0].length, { text: decoded })
  s.pos += m[0].length
  return true
}

/**
 * Inline formula (not in markdown-it's commonmark set, so before `escape`): `\(…\)` and,
 * when switched on, `$…$` with Pandoc's limits (no blank after the opening `$`, none before
 * the closing one, no digit right after it).
 */
const math: Rule = (s, silent) => {
  const src = s.src
  const start = s.pos
  let open = 0
  let close = -1
  if (mathOptions.bracket && src.startsWith('\\(', start)) {
    open = 2
    close = src.indexOf('\\)', start + 2)
  } else if (mathOptions.inlineDollar && src.charCodeAt(start) === 0x24 && src.charCodeAt(start + 1) !== 0x24) {
    open = 1
    close = dollarClose(src, start, s.posMax, mathOptions.legacyDollar)
    if (close < 0) return false
  } else return false
  if (close < 0 || close + open > s.posMax) return false
  if (!silent) s.leaf('math', start, close + open, { open: [start, start + open], close: [close, close + open], text: src.slice(start + open, close) })
  s.pos = close + open
  return true
}

/**
 * Emoji short code `:name:` with a known name (not in markdown-it's set; the export uses
 * markdown-it-emoji, which only looks at plain text, so escapes, code, URLs and HTML stay).
 * Unknown names are text. `text` already stops at `:`.
 */
const emoji: Rule = (s, silent) => {
  const start = s.pos
  if (s.src.charCodeAt(start) !== 0x3a) return false
  let pos = start + 1
  while (pos < s.posMax && isEmojiNameChar(s.src.charCodeAt(pos))) pos++
  if (pos === start + 1 || pos >= s.posMax || s.src.charCodeAt(pos) !== 0x3a) return false
  const char = emojiChar(s.src.slice(start + 1, pos))
  if (!char) return false
  if (!silent) s.leaf('emoji', start, pos + 1, { open: [start, start + 1], close: [pos, pos + 1], text: char })
  s.pos = pos + 1
  return true
}

const UNESCAPE_SPACE = /(^|[^\\])(\\\\)*\s/

/**
 * `~sub~` and `^sup^` when switched on (rules of markdown-it-sub/-sup): a single marker, the
 * closing one found by skipping tokens, no unescaped blank inside; the content is plain text.
 */
function scriptRule(marker: number, kind: 'sub' | 'sup', on: () => boolean): Rule {
  return (s, silent) => {
    const start = s.pos
    if (s.src.charCodeAt(start) !== marker || silent || !on()) return false
    const max = s.posMax
    if (start + 2 >= max) return false
    s.pos = start + 1
    let found = false
    while (s.pos < max) {
      if (s.src.charCodeAt(s.pos) === marker) {
        found = true
        break
      }
      skipToken(s)
    }
    if (!found || start + 1 === s.pos || UNESCAPE_SPACE.test(s.src.slice(start + 1, s.pos))) {
      s.pos = start
      return false
    }
    const end = s.pos
    const span: InlineSpan = { kind, from: start, to: end + 1, open: [start, start + 1], close: [end, end + 1], children: [] }
    s.pos = start
    s.push({ type: 'span', from: start, to: end + 1, span })
    s.pos = end + 1
    return true
  }
}
const subscript = scriptRule(0x7e, 'sub', () => prefs.markdown.subscript)
const superscript = scriptRule(0x5e, 'sup', () => prefs.markdown.superscript)

const RULES: Rule[] = [text, newline, math, escape, backtick, strikethrough, emphasis, superscript, subscript, link, image, autolink, htmlInline, entity, emoji]

function skipToken(s: State) {
  const pos = s.pos
  const cached = s.cache.get(pos)
  if (cached !== undefined) {
    s.pos = cached
    return
  }
  let ok = false
  for (const rule of RULES) {
    ok = rule(s, true)
    if (ok) break
  }
  if (!ok) s.pos++
  s.cache.set(pos, s.pos)
}

function tokenize(s: State) {
  const end = s.posMax
  while (s.pos < end) {
    let ok = false
    for (const rule of RULES) {
      ok = rule(s, false)
      if (ok) break
    }
    if (ok) {
      if (s.pos >= end) break
      continue
    }
    s.pos++
  }
  s.flush(end)
}

/** Tokenize [from, to) as its own delimiter level (link text) within the same state. */
function nested(s: State, from: number, to: number): InlineSpan[] {
  const outer = s.level
  const max = s.posMax
  s.level = new Level()
  s.pos = from
  s.posMax = to
  s.last = from
  tokenize(s)
  const spans = finish(s, s.level)
  s.level = outer
  s.posMax = max
  return spans
}

// ---------- post-processing: pair delimiters, build the tree ----------

function balance(d: Delim[]) {
  const bottom: Record<number, number[]> = {}
  if (!d.length) return
  let header = 0
  let lastTok = -2
  const jumps: number[] = []
  for (let ci = 0; ci < d.length; ci++) {
    const closer = d[ci]
    jumps.push(0)
    if (d[header].marker !== closer.marker || lastTok !== closer.tok - 1) header = ci
    lastTok = closer.tok
    if (!closer.close) continue
    const b = (bottom[closer.marker] ??= [-1, -1, -1, -1, -1, -1])
    const slot = (closer.open ? 3 : 0) + (closer.length % 3)
    const minOpener = b[slot]
    let oi = header - jumps[header] - 1
    let newMin = oi
    for (; oi > minOpener; oi -= jumps[oi] + 1) {
      const opener = d[oi]
      if (opener.marker !== closer.marker) continue
      if (opener.open && opener.end < 0) {
        let odd = false
        if (opener.close || closer.open) {
          if ((opener.length + closer.length) % 3 === 0) {
            if (opener.length % 3 !== 0 || closer.length % 3 !== 0) odd = true
          }
        }
        if (!odd) {
          const lastJump = oi > 0 && !d[oi - 1].open ? jumps[oi - 1] + 1 : 0
          jumps[ci] = ci - oi + lastJump
          jumps[oi] = lastJump
          closer.open = false
          opener.end = ci
          opener.close = false
          newMin = -1
          lastTok = -2
          break
        }
      }
    }
    if (newMin !== -1) b[(closer.open ? 3 : 0) + (closer.length % 3)] = newMin
  }
}

function pair(kind: InlineKind, openToks: Tok[], closeToks: Tok[], roles: Map<Tok, Role>) {
  const p: Pair = {
    span: { kind, from: 0, to: 0, open: [0, 0], close: [0, 0], children: [] },
    openToks,
    closeToks,
  }
  openToks.forEach((t, i) => roles.set(t, { kind: i === 0 ? 'open' : 'markup', pair: p }))
  closeToks.forEach((t, i) => roles.set(t, { kind: i === closeToks.length - 1 ? 'close' : 'markup', pair: p }))
}

function finish(s: State, level: Level): InlineSpan[] {
  const { toks, delims } = level
  const src = s.src
  balance(delims)
  const roles = new Map<Tok, Role>()

  // strikethrough
  const lone: number[] = []
  for (const marker of [0x7e, 0x3d]) {
    for (const sd of delims) {
      if (sd.marker !== marker || sd.end === -1) continue
      const ed = delims[sd.end]
      pair(marker === 0x7e ? 'strike' : 'mark', [sd.obj], [ed.obj], roles)
      const prev = toks[ed.tok - 1]
      if (prev && prev.type === 'text' && prev.to - prev.from === 1 && src.charCodeAt(prev.from) === marker) lone.push(ed.tok - 1)
    }
  }
  // a lone `~` before closing `~~` renders after the closer: move it there
  while (lone.length) {
    const i = lone.pop()!
    let j = i + 1
    const lk = src[toks[i].from] === '~' ? 'strike' : 'mark'
    while (j < toks.length && roles.get(toks[j])?.kind === 'close' && roles.get(toks[j])!.pair.span.kind === lk) j++
    j--
    if (i === j) continue
    const loneTok = toks[i]
    for (let k = i + 1; k <= j; k++) {
      toks[k].from--
      toks[k].to--
      toks[k - 1] = toks[k]
    }
    loneTok.from = toks[j - 1].to
    loneTok.to = loneTok.from + 1
    toks[j] = loneTok
  }

  // emphasis, from the end
  for (let i = delims.length - 1; i >= 0; i--) {
    const sd = delims[i]
    if ((sd.marker !== 0x5f && sd.marker !== 0x2a) || sd.end === -1) continue
    const ed = delims[sd.end]
    const strong =
      i > 0 &&
      delims[i - 1].end === sd.end + 1 &&
      delims[i - 1].marker === sd.marker &&
      delims[i - 1].tok === sd.tok - 1 &&
      delims[sd.end + 1].tok === ed.tok + 1
    if (strong) {
      pair('strong', [delims[i - 1].obj, sd.obj], [ed.obj, delims[sd.end + 1].obj], roles)
      i--
    } else pair('em', [sd.obj], [ed.obj], roles)
  }

  // tree
  const root: InlineSpan[] = []
  const stack: InlineSpan[] = []
  const current = () => (stack.length ? stack[stack.length - 1].children : root)
  for (const tok of toks) {
    const r = roles.get(tok)
    if (r) {
      const p = r.pair
      if (r.kind === 'open') {
        const sp = p.span
        sp.open = [p.openToks[0].from, p.openToks[p.openToks.length - 1].to]
        sp.close = [p.closeToks[0].from, p.closeToks[p.closeToks.length - 1].to]
        sp.from = sp.open[0]
        sp.to = sp.close[1]
        current().push(sp)
        stack.push(sp)
      } else if (r.kind === 'close') {
        const at = stack.lastIndexOf(p.span)
        if (at >= 0) stack.length = at
      }
    } else if (tok.type === 'span') current().push(tok.span!)
  }
  return root
}

/**
 * Parse the inline content in src[from, to). `refs` are the document's link reference
 * definitions; without them reference links are not recognized (like markdown-it).
 */
export function parseInline(src: string, from = 0, to = src.length, refs?: Refs): InlineSpan[] {
  const s = new State(src, from, to, refs)
  tokenize(s)
  const spans = finish(s, s.level)
  if (prefs.markdown.autoLinks) linkify(src, from, to, spans)
  return spans
}

/** Spans whose content is text that may hold bare addresses. */
const LINKIFY_INTO = new Set<InlineKind>(['strong', 'em', 'strike', 'mark'])

/**
 * Bare addresses (`www.…`, `https://…`, mail addresses) in plain text become `url` spans, like
 * markdown-it's linkify option: not inside links, images, code, formulas, HTML `<a>…</a>`.
 */
function linkify(src: string, from: number, to: number, spans: InlineSpan[]) {
  const found: InlineSpan[] = []
  let inA = 0
  const gap = (a: number, b: number) => {
    if (b <= a || inA > 0) return
    const text = src.slice(a, b)
    if (!md.linkify.test(text)) return
    for (const m of md.linkify.match(text) ?? []) {
      const href = md.normalizeLink(m.url)
      if (!md.validateLink(href)) continue
      const f = a + m.index
      const t = a + m.lastIndex
      found.push({ kind: 'url', from: f, to: t, open: [f, f], close: [t, t], children: [], href, text: m.text })
    }
  }
  let at = from
  for (const sp of spans) {
    gap(at, sp.from)
    at = sp.to
    if (sp.kind === 'html') {
      if (/^<a[\s>]/i.test(src.slice(sp.from, sp.to))) inA++
      else if (/^<\/a\s*>/i.test(src.slice(sp.from, sp.to))) inA = Math.max(0, inA - 1)
    }
    if (LINKIFY_INTO.has(sp.kind)) linkify(src, sp.open[1], sp.close[0], sp.children)
  }
  gap(at, to)
  if (!found.length) return
  spans.push(...found)
  spans.sort((x, y) => x.from - y.from)
}

/** Visit all spans depth-first. */
export function walkSpans(spans: InlineSpan[], fn: (s: InlineSpan, depth: number) => void, depth = 0) {
  for (const s of spans) {
    fn(s, depth)
    walkSpans(s.children, fn, depth + 1)
  }
}
