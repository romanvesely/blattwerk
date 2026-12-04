// Smart punctuation: typographic quotes, dashes from `--`/`---`, `…` from `...`.
// The "typing" mode (smartQuotes = typing) replaces while typing (see typing.ts) and saves the
// typographic characters; otherwise the editor only shows them: the ASCII stays in the text,
// is hidden and a widget with the typographic character stands in its place (revealed while
// the cursor touches it). Dashes and `…` follow the same mode: typed in "typing" mode, else shown.
// Never in code, math, YAML, HTML, link destinations; a backslash keeps the character.
// Also here: the whitespace display while writing (class on #write).

import { Plugin, PluginKey, type EditorState } from 'prosemirror-state'
import { Decoration, DecorationSet } from 'prosemirror-view'
import type { Node } from 'prosemirror-model'
import { parseInline, type InlineSpan } from './inline'
import { inlineRange } from './decorations'
import { mathOptions, prefs } from './nodes/options'

export interface QuotePair {
  double: [open: string, close: string]
  single: [open: string, close: string]
}

/** Quote characters for a language: „…“ ‚…‘ for German, “…” ‘…’ otherwise. */
export function quotePair(lang: string): QuotePair {
  return /^de(?![a-z])/i.test(lang) ? { double: ['„', '“'], single: ['‚', '‘'] } : { double: ['“', '”'], single: ['‘', '’'] }
}

/** Apostrophe in every language. */
export const APOSTROPHE = '’'

const systemLang = () => (typeof navigator !== 'undefined' && navigator.language) || 'en'

/** Document language: `lang` in the YAML front matter, else the system's. */
export function docLang(doc: Node): string {
  const first = doc.firstChild
  if (first?.type.name === 'meta_block') {
    const m = /^lang:[ \t]*["']?([A-Za-z][\w-]*)/m.exec(first.textContent)
    if (m) return m[1]
  }
  return systemLang()
}

/** How smart punctuation works now: per kind 'off', 'typing' (typed and saved) or 'display' (shown). */
export function smartModes(): { quotes: 'off' | 'typing' | 'display'; dashes: 'off' | 'typing' | 'display' } {
  const m = prefs.markdown
  return {
    quotes: m.smartQuotes,
    dashes: m.smartDashes === 'off' ? 'off' : m.smartQuotes === 'typing' ? 'typing' : 'display',
  }
}

/** Dash for a run of 2 or 3 hyphens. */
export const dashFor = (len: number) => (len === 3 || prefs.markdown.smartDashes === 'em' ? '—' : '–')

const WORD = /[\p{L}\p{N}]/u
/** A quote after this character opens (start, space, opening bracket or quote, dash). */
export const opensAfter = (prev: string | undefined) => prev === undefined || /[\s([{<\-–—/„“‚‘«‹"']/.test(prev)

/** Odd number of backslashes right before `at`: the character there is escaped. */
export function escapedAt(text: string, at: number): boolean {
  let n = 0
  for (let i = at - 1; i >= 0 && text[i] === '\\'; i--) n++
  return n % 2 === 1
}

/** Ranges of a block's text where nothing is converted: code, math, HTML, autolinks, escapes, link destinations. */
function excluded(spans: InlineSpan[], out: [number, number][] = []): [number, number][] {
  for (const s of spans) {
    if (s.kind === 'code' || s.kind === 'math' || s.kind === 'html' || s.kind === 'autolink' || s.kind === 'escape' || s.kind === 'entity')
      out.push([s.from, s.to])
    else {
      if (s.kind === 'link' || s.kind === 'image') out.push(s.close)
      excluded(s.children, out)
    }
  }
  return out
}

/** Blocks without smart punctuation at all. */
const rawBlock = (node: Node) => node.type.spec.code || node.type.name === 'ref_def'

/**
 * May typed text at `offset` of the textblock `node` become typographic? Also catches
 * constructs that are still open while typing (`` `code``, `<tag`, `](url`, `\(`, `$`).
 */
export function plainAt(node: Node, offset: number): boolean {
  if (!node.isTextblock || rawBlock(node)) return false
  const range = inlineRange(node)
  const text = node.textContent
  const start = range ? range[0] : text.length
  // inside a heading's `#` marker
  if (offset < start && /\S/.test(text.slice(0, offset))) return false
  for (const [a, b] of excluded(parseInline(text, Math.min(start, text.length), text.length))) if (a < offset && offset < b) return false
  const before = text.slice(Math.min(start, offset), offset)
  let ticks = 0
  let dollars = 0
  for (let i = 0; i < before.length; i++) {
    if (escapedAt(before, i)) continue
    if (before[i] === '`') ticks++
    if (before[i] === '$') dollars++
  }
  if (ticks % 2) return false
  if (mathOptions.inlineDollar && dollars % 2) return false
  if (mathOptions.bracket && before.lastIndexOf('\\(') > before.lastIndexOf('\\)')) return false
  if (/<[A-Za-z/!?][^<>]*$/.test(before)) return false
  if (/\]\([^)]*$/.test(before)) return false
  return true
}

/** Opening quote characters still open in `before` (German single quotes close with ‘, not with the apostrophe). */
function singleOpen(before: string, q: QuotePair): boolean {
  if (q.single[1] === APOSTROPHE) return false
  let open = 0
  for (const c of before) {
    if (c === q.single[0]) open++
    else if (c === q.single[1] && open) open--
  }
  return open > 0
}

/** Typographic character for a quote typed after `before` and followed by `next`; open: it starts a pair. */
export function smartQuote(ch: '"' | "'", before: string, next: string | undefined, q: QuotePair): { char: string; open: boolean } {
  const prev = before ? before[before.length - 1] : undefined
  if (opensAfter(prev)) return { char: ch === '"' ? q.double[0] : q.single[0], open: true }
  if (ch === '"') return { char: q.double[1], open: false }
  // after a letter: apostrophe, unless it closes an open single quote at the end of a word
  const closes = singleOpen(before, q) && !(next && WORD.test(next))
  return { char: closes ? q.single[1] : APOSTROPHE, open: false }
}

/**
 * A run of 2 or 3 hyphens ending `before`, to become a dash when `typed` follows. Not at the
 * start of a line (rules, setext underlines, YAML), not in tables (`|---|`, `:--`), HTML
 * comments (`<!--`, `-->`) and arrows, not when escaped.
 */
export function dashRun(before: string, typed: string): number {
  const m = /(-{2,3})$/.exec(before)
  if (!m || typed === '-' || /[>|:]/.test(typed)) return 0
  const at = before.length - m[1].length
  const prev = before[at - 1]
  if (prev === undefined || prev === '\n' || prev === '-' || /[|:!<\\]/.test(prev)) return 0
  if (/^[ \t]*$/.test(before.slice(before.lastIndexOf('\n') + 1, at))) return 0
  return m[1].length
}

interface Spot {
  at: number
  len: number
  char: string
}

const spotCache = new WeakMap<Node, { key: string; spots: Spot[] }>()

/** Where a textblock shows typographic characters in place of ASCII (offsets in its text). */
export function smartSpots(node: Node, q: QuotePair, quotes: boolean, dashes: boolean): Spot[] {
  const key = `${q.double.join('')}${quotes}${dashes}${prefs.markdown.smartDashes}${mathOptions.inlineDollar}${mathOptions.bracket}`
  const hit = spotCache.get(node)
  if (hit?.key === key) return hit.spots
  const spots: Spot[] = []
  const range = rawBlock(node) ? null : inlineRange(node)
  if (range) {
    const text = node.textContent
    const skip = excluded(parseInline(text, range[0], range[1]))
    const free = (a: number, b: number) => !skip.some(([x, y]) => a < y && b > x)
    let i = range[0]
    while (i < range[1]) {
      const c = text[i]
      if (quotes && (c === '"' || c === "'") && free(i, i + 1) && !escapedAt(text, i)) {
        const r = smartQuote(c, text.slice(range[0], i), text[i + 1], q)
        spots.push({ at: i, len: 1, char: r.char })
        i++
        continue
      }
      if (dashes && c === '-') {
        const run = /^-+/.exec(text.slice(i, range[1]))![0].length
        const len = run >= 2 && run <= 3 && free(i, i + run) ? dashRun(text.slice(0, i + run), text[i + run] ?? ' ') : 0
        if (len) spots.push({ at: i, len, char: dashFor(len) })
        i += run
        continue
      }
      if (dashes && c === '.') {
        const run = /^\.+/.exec(text.slice(i, range[1]))![0].length
        if (run === 3 && free(i, i + 3) && !escapedAt(text, i)) spots.push({ at: i, len: 3, char: '…' })
        i += run
        continue
      }
      i++
    }
  }
  spotCache.set(node, { key, spots })
  return spots
}

function smartWidget(char: string) {
  return () => {
    const el = document.createElement('span')
    el.className = 'md-smart'
    el.textContent = char
    return el
  }
}

/** Decorations of the display mode: ASCII hidden, typographic widget in its place. */
export function smartDecorations(state: EditorState): DecorationSet {
  const modes = smartModes()
  const quotes = modes.quotes === 'display'
  const dashes = modes.dashes === 'display'
  if (!quotes && !dashes) return DecorationSet.empty
  const q = quotePair(docLang(state.doc))
  const { from: selFrom, to: selTo } = state.selection
  const decos: Decoration[] = []
  state.doc.descendants((node, pos) => {
    if (!node.isTextblock) return true
    const start = pos + 1
    for (const s of smartSpots(node, q, quotes, dashes)) {
      const a = start + s.at
      const b = a + s.len
      // the cursor at or in the characters shows them as typed
      if (selFrom <= b && selTo >= a) continue
      decos.push(Decoration.inline(a, b, { class: 'md-hidden md-smart-src' }))
      decos.push(Decoration.widget(a, smartWidget(s.char), { side: 1, key: 'smart:' + s.char, ignoreSelection: true, marks: [] }))
    }
    return false
  })
  return DecorationSet.create(state.doc, decos)
}

export const smartKey = new PluginKey('smart')

export const smartPlugin = new Plugin({
  key: smartKey,
  props: { decorations: smartDecorations },
})

/** With whitespaceWriting = collapse, #write gets a class that collapses spaces and single breaks. */
export const whitespacePlugin = new Plugin({
  props: {
    attributes: (): Record<string, string> => (prefs.markdown.whitespaceWriting === 'collapse' ? { class: 'bw-ws-collapse' } : {}),
  },
})
