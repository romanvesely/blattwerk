// Markdown -> HTML body for export. Same markdown-it base as the editor (src/editor/md.ts:
// commonmark + table + strikethrough), plus the block and inline extensions the editor shows:
// YAML front matter (read, not output), [toc], footnotes, math, alerts, task lists,
// highlight/sub/sup, heading anchors. Never touches the editor DOM.

import { linkifyWww } from '../../editor/linkify-www'
import MarkdownIt from 'markdown-it'
import type { StateBlock, StateCore, StateInline, Token } from 'markdown-it'
import footnote from 'markdown-it-footnote'
import mark from 'markdown-it-mark'
import sub from 'markdown-it-sub'
import sup from 'markdown-it-sup'
import { full as emoji } from 'markdown-it-emoji'
import yaml from 'js-yaml'
import { mathOptions, prefs } from '../../editor/nodes/options'
import { dollarClose } from '../../editor/nodes/math-rule'
import { atxHeading, HEADING_ALT } from '../../editor/nodes/heading-rule'
// `t` is the usual name for tokens in this file
import { t as translate } from '../../i18n'

/**
 * Hooks for rendered math and diagrams (the export hangs MathJax SVG and Mermaid SVG in here).
 * Defaults: math as TeX source in span.math, diagrams as ordinary code blocks.
 */
export interface Renderers {
  math(tex: string, display: boolean): string
  /** HTML for a diagram fence, or null to output it as a code block */
  diagram(lang: string, code: string): string | null
}

export const DIAGRAM_LANGS = new Set(['mermaid', 'sequence', 'flow', 'flowchart'])

export const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

export const defaultRenderers: Renderers = {
  math: (tex, display) =>
    display
      ? `<span class="math display">$$\n${escapeHtml(tex)}\n$$</span>`
      : `<span class="math inline">$${escapeHtml(tex)}$</span>`,
  diagram: () => null,
}

export interface Heading {
  level: number
  text: string
  id: string
}

export interface Rendered {
  /** inner HTML of #write */
  body: string
  headings: Heading[]
  /** YAML front matter, {} if none or invalid */
  meta: Record<string, unknown>
  /** YAML title, else first heading of level 1, else '' */
  title: string
}

export interface RenderOptions {
  renderers?: Partial<Renderers>
  /** rewrites relative image sources (export target elsewhere than the document) */
  imageSrc?: (src: string) => string
  /** language for typographic quotes; default: YAML `lang`, else the system's */
  lang?: string
}

/** The Markdown preferences the export follows (same as the editor's, see options.ts). */
interface Syntax {
  inlineDollar: boolean
  legacyDollar: boolean
  codeMath: boolean
  diagrams: boolean
  alerts: boolean
  subscript: boolean
  superscript: boolean
  highlight: boolean
  autoLinks: boolean
  quotes: boolean
  dashes: 'off' | 'en-em' | 'em'
  /** markdown-it quote characters: double open/close, single open/close */
  quoteChars: string
  /** `#` needs a blank after it */
  strict: boolean
}

/** „…“ for German, “…” otherwise (the editor side has its own quotePair). */
export const quoteChars = (lang: string) => (/^de(?![a-z])/i.test(lang) ? '„“‚‘' : '“”‘’')

function syntax(lang: string): Syntax {
  const m = prefs.markdown
  return {
    inlineDollar: mathOptions.inlineDollar,
    legacyDollar: mathOptions.legacyDollar,
    codeMath: m.codeMath,
    diagrams: m.diagrams,
    alerts: m.alerts,
    subscript: m.subscript,
    superscript: m.superscript,
    highlight: m.highlight,
    autoLinks: m.autoLinks,
    quotes: m.smartQuotes !== 'off',
    dashes: m.smartDashes,
    quoteChars: quoteChars(lang),
    strict: m.strict,
  }
}

const systemLang = () => Intl.DateTimeFormat().resolvedOptions().locale

/** `--` and `---` in text as dashes: en and em, or both em. Code and raw HTML stay as written. */
function dashes(mode: 'en-em' | 'em') {
  return (state: StateCore) => {
    for (const t of state.tokens) {
      if (t.type !== 'inline') continue
      for (const c of t.children ?? []) {
        if (c.type !== 'text' || !c.content.includes('--')) continue
        c.content = c.content.replace(/(?<!-)---(?!-)/g, '\u2014').replace(/(?<!-)--(?!-)/g, mode === 'em' ? '\u2014' : '\u2013')
      }
    }
  }
}

/** Same anchor rule as the editor: lower case, punctuation dropped, spaces as `-`, repeats get -1, -2 … */
export function headingSlug(visible: string) {
  return visible
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .replace(/\s+/g, '-')
}

const FRONT_MATTER = /^---[ \t]*\r?\n([\s\S]*?)\r?\n(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/

/** Splits off the YAML front matter. Invalid YAML counts as none, but the block is still not output. */
export function splitFrontMatter(source: string): { meta: Record<string, unknown>; body: string } {
  const m = FRONT_MATTER.exec(source)
  if (!m) return { meta: {}, body: source }
  let meta: Record<string, unknown> = {}
  try {
    const v = yaml.load(m[1])
    if (v && typeof v === 'object' && !Array.isArray(v)) meta = v as Record<string, unknown>
  } catch {
    // keep empty
  }
  return { meta, body: source.slice(m[0].length) }
}

// --- math ---------------------------------------------------------------------------------

/** `\(…\)`: rendered as inline math (as in the editor). */
function mathParen(state: StateInline, silent: boolean) {
  const src = state.src
  const start = state.pos
  if (!src.startsWith('\\(', start)) return false
  const end = src.indexOf('\\)', start + 2)
  if (end < 0 || end + 2 > state.posMax) return false
  if (!silent) {
    const t = state.push('math_inline', 'span', 0)
    t.content = src.slice(start + 2, end)
    t.markup = '\\('
  }
  state.pos = end + 2
  return true
}

/** `$…$` with the editor's rule (strict, or the looser legacy one). */
const mathInline = (legacy: boolean) => (state: StateInline, silent: boolean) => {
  const src = state.src
  const start = state.pos
  const end = dollarClose(src, start, state.posMax, legacy)
  if (end < 0) return false
  if (!silent) {
    const t = state.push('math_inline', 'span', 0)
    t.content = src.slice(start + 1, end)
    t.markup = '$'
  }
  state.pos = end + 1
  return true
}

function mathBlock(state: StateBlock, startLine: number, endLine: number, silent: boolean) {
  const lineText = (l: number) => state.src.slice(state.bMarks[l] + state.tShift[l], state.eMarks[l])
  if (state.sCount[startLine] - state.blkIndent >= 4) return false
  const first = lineText(startLine)
  if (!first.startsWith('$$')) return false
  const rest = first.slice(2)
  let content: string
  let last = startLine
  // $$ … $$ on one line
  const one = /^(.*?)\$\$[ \t]*$/.exec(rest)
  if (one && rest.trim() !== '') {
    content = one[1]
  } else {
    if (rest.trim() !== '') return false
    let l = startLine + 1
    const lines: string[] = []
    for (; l < endLine; l++) {
      const t = lineText(l)
      if (/^\$\$[ \t]*$/.test(t)) break
      if (state.sCount[l] < state.blkIndent) return false
      lines.push(state.src.slice(state.bMarks[l] + Math.min(state.tShift[l], state.blkIndent), state.eMarks[l]))
    }
    if (l >= endLine) return false
    content = lines.join('\n')
    last = l
  }
  if (silent) return true
  const t = state.push('math_block', 'div', 0)
  t.block = true
  t.content = content
  t.map = [startLine, last + 1]
  t.markup = '$$'
  state.line = last + 1
  return true
}

// --- [toc], alerts, task lists, anchors ---------------------------------------------------

type AlertKind = 'note' | 'tip' | 'important' | 'warning' | 'caution'

function inlineText(t: Token): string {
  return (t.children ?? [])
    .map((c) => (c.type === 'text' || c.type === 'code_inline' || c.type === 'math_inline' ? c.content : c.type === 'softbreak' ? ' ' : ''))
    .join('')
}

/** Before inline parsing: [toc] paragraphs, alert markers, task markers. */
const blockMarkers = (alerts: boolean) => (state: StateCore) => {
  const tokens = state.tokens
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i]
    if (t.type === 'paragraph_open' && tokens[i + 1]?.type === 'inline' && /^\[toc\]$/i.test(tokens[i + 1].content.trim())) {
      const toc = new state.Token('toc', 'div', 0)
      toc.block = true
      toc.map = t.map
      tokens.splice(i, 3, toc)
      continue
    }
    if (alerts && t.type === 'blockquote_open' && tokens[i + 1]?.type === 'paragraph_open' && tokens[i + 2]?.type === 'inline') {
      const inline = tokens[i + 2]
      const m = /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\][ \t]*(?:\n|$)/i.exec(inline.content)
      if (m) {
        const kind = m[1].toLowerCase()
        t.meta = { alert: kind }
        tokens[i + 1].meta = { alert: kind }
        inline.content = inline.content.slice(m[0].length)
        const close = closing(tokens, i)
        if (close) close.meta = { alert: kind }
      }
    }
    if (t.type === 'list_item_open' && tokens[i + 1]?.type === 'paragraph_open' && tokens[i + 2]?.type === 'inline') {
      const inline = tokens[i + 2]
      const m = /^\[([ xX])\](?:[ \t]+|$)/.exec(inline.content)
      if (m) {
        t.meta = { task: m[1] !== ' ' }
        inline.content = inline.content.slice(m[0].length)
      }
    }
  }
}

function closing(tokens: Token[], i: number): Token | undefined {
  const open = tokens[i]
  for (let j = i + 1; j < tokens.length; j++) if (tokens[j].level === open.level && tokens[j].nesting === -1) return tokens[j]
  return undefined
}

/** After inline parsing: heading anchors and the heading list. */
function anchors(state: StateCore) {
  const slugs = new Map<string, number>()
  const headings: Heading[] = []
  const tokens = state.tokens
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i]
    if (t.type !== 'heading_open') continue
    const text = inlineText(tokens[i + 1]).trim()
    const base = headingSlug(text)
    const n = slugs.get(base) ?? 0
    slugs.set(base, n + 1)
    const id = n ? `${base}-${n}` : base
    t.attrSet('id', id)
    headings.push({ level: Number(t.tag.slice(1)), text, id })
  }
  state.env.headings = headings
}

function tocHtml(headings: Heading[]) {
  const items = headings
    .map((h) => `<span role="listitem" class="md-toc-item md-toc-h${h.level}" data-ref="${escapeHtml(h.id)}"><a class="md-toc-inner" href="#${escapeHtml(h.id)}">${escapeHtml(h.text)}</a></span>`)
    .join('')
  return `<div class="md-toc" mdtype="toc"><p class="md-toc-content" role="list">${items}</p></div>\n`
}

// --- instance ------------------------------------------------------------------------------

/** Language of a fence's info string. */
const langOf = (info: string) => info.trim().split(/\s+/)[0] ?? ''

function createMd(r: Renderers, x: Syntax, imageSrc?: (src: string) => string) {
  const md = new MarkdownIt('commonmark', { linkify: x.autoLinks, typographer: x.quotes, quotes: x.quoteChars }).enable(['table', 'strikethrough'])
  md.use(footnote)
  md.block.ruler.at('heading', atxHeading(() => x.strict), { alt: HEADING_ALT })
  // `:smile:` as the character, like the editor shows it; no `:)` shortcuts (the editor has none)
  md.use(emoji, { shortcuts: {} })
  // extensions only when switched on, as in the editor (src/editor/nodes/options.ts)
  if (x.highlight) md.use(mark)
  if (x.subscript) md.use(sub)
  if (x.superscript) md.use(sup)
  if (x.autoLinks) {
    md.enable('linkify')
    linkifyWww(md)
  }
  if (x.quotes) md.enable('smartquotes')
  if (x.dashes !== 'off') md.core.ruler.after('inline', 'blattwerk_dashes', dashes(x.dashes))
  if (x.inlineDollar) md.inline.ruler.before('escape', 'math_inline', mathInline(x.legacyDollar))
  md.inline.ruler.before('escape', 'math_paren', mathParen)
  md.block.ruler.before('fence', 'math_block', mathBlock, { alt: ['paragraph', 'reference', 'blockquote', 'list'] })
  md.core.ruler.before('inline', 'blattwerk_markers', blockMarkers(x.alerts))
  md.core.ruler.push('blattwerk_anchors', anchors)

  const rules = md.renderer.rules
  rules.math_inline = (tokens, idx) => r.math(tokens[idx].content, false)
  rules.math_block = (tokens, idx) => `<div class="md-math-block" mdtype="math_block">${r.math(tokens[idx].content.replace(/\n$/, ''), true)}</div>\n`
  rules.toc = (_tokens, _idx, _o, env) => tocHtml((env as { headings?: Heading[] } | undefined)?.headings ?? [])

  rules.fence = (tokens, idx, options, env, self) => {
    const t = tokens[idx]
    const lang = langOf(t.info)
    const code = t.content.replace(/\n$/, '')
    if (lang === 'math' && x.codeMath) return rules.math_block!(tokens, idx, options, env, self)
    if (DIAGRAM_LANGS.has(lang) && x.diagrams) {
      const html = r.diagram(lang, code)
      if (html != null) return `<div class="md-diagram" lang="${escapeHtml(lang)}">${html}</div>\n`
    }
    return `<pre class="md-fences mock-cm" lang="${escapeHtml(lang)}" spellcheck="false"><code${lang ? ` class="language-${escapeHtml(lang)}"` : ''}>${escapeHtml(code)}\n</code></pre>\n`
  }

  const defaultImage = rules.image!
  rules.image = (tokens, idx, options, env, self) => {
    const t = tokens[idx]
    const src = t.attrGet('src')
    if (src && imageSrc) t.attrSet('src', imageSrc(String(src)))
    return defaultImage(tokens, idx, options, env, self)
  }

  rules.blockquote_open = (tokens, idx) => {
    const kind = tokens[idx].meta?.alert
    return kind ? `<div class="md-alert md-alert-${kind}">\n` : '<blockquote>\n'
  }
  rules.blockquote_close = (tokens, idx) => (tokens[idx].meta?.alert ? '</div>\n' : '</blockquote>\n')
  rules.paragraph_open = (tokens, idx, options, _env, self) => {
    const kind = tokens[idx].meta?.alert
    const open = self.renderToken(tokens, idx, options)
    if (!kind) return open
    const label = `<span class="md-alert-text md-alert-text-${kind}"><span class="md-alert-text-container" data-text="${kind}">${translate(`export.alert.${kind as AlertKind}`)}</span></span>`
    const empty = tokens[idx + 1]?.content === ''
    return open + label + (empty ? '' : '<br>\n')
  }
  rules.list_item_open = (tokens, idx, options, _env, self) => {
    const t = tokens[idx]
    if (t.meta?.task === undefined) return self.renderToken(tokens, idx, options)
    const done = t.meta.task as boolean
    return `<li class="md-task-list-item task-list-item ${done ? 'task-list-done' : 'task-list-not-done'}"><input type="checkbox" disabled${done ? ' checked' : ''}>`
  }

  // footnotes: own markup with the class names themes know (sup.md-footnote, .footnotes-area)
  // a reused footnote shows the same number again (ids stay unique through the anchor)
  rules.footnote_caption = (tokens, idx) => String((tokens[idx].meta as { id: number }).id + 1)
  rules.footnote_block_open = () => '<div class="footnotes-area">\n<hr>\n<ol class="footnotes">\n'
  rules.footnote_block_close = () => '</ol>\n</div>\n'
  const ref = rules.footnote_ref!
  rules.footnote_ref = (...a) => ref(...a).replace('class="footnote-ref"', 'class="md-footnote"')
  return md
}

const cache = new Map<string, ReturnType<typeof createMd>>()

/** Document language: YAML `lang`, else the given one, else the system's. */
const docLang = (meta: Record<string, unknown>, lang?: string) => (typeof meta.lang === 'string' ? meta.lang : (lang ?? systemLang()))

// --- rendered math and diagrams ------------------------------------------------------------

export interface Renderables {
  /** formulas in document order */
  math: { tex: string; display: boolean }[]
  /** diagram fences in document order */
  diagrams: { lang: string; code: string }[]
}

/** Formulas and diagram fences of a document in the order the export writes them. */
export function collectRenderables(source: string, lang?: string): Renderables {
  const { meta, body } = splitFrontMatter(source)
  const x = syntax(docLang(meta, lang))
  const md = createMd(defaultRenderers, x)
  const out: Renderables = { math: [], diagrams: [] }
  const walk = (tokens: Token[]) => {
    for (const t of tokens) {
      if (t.type === 'math_block') out.math.push({ tex: t.content.replace(/\n$/, ''), display: true })
      else if (t.type === 'math_inline') out.math.push({ tex: t.content, display: false })
      else if (t.type === 'fence') {
        const lang = langOf(t.info)
        const code = t.content.replace(/\n$/, '')
        if (lang === 'math' && x.codeMath) out.math.push({ tex: code, display: true })
        else if (DIAGRAM_LANGS.has(lang) && x.diagrams) out.diagrams.push({ lang, code })
      }
      if (t.children) walk(t.children)
    }
  }
  walk(md.parse(body, {}))
  return out
}

const mathKey = (tex: string, display: boolean) => (display ? 'D:' : 'I:') + tex
const diagramKey = (lang: string, code: string) => lang + '\n' + code

/**
 * Sync renderers from results prepared ahead (index-aligned with collectRenderables).
 * Each formula/diagram text takes its results in order; missing or failed ones fall back to the defaults.
 */
export function preparedRenderers(items: Renderables, math: (string | null)[], diagrams: (string | null)[]): Renderers {
  const queues = new Map<string, (string | null)[]>()
  const put = (k: string, v: string | null) => {
    if (!queues.has(k)) queues.set(k, [])
    queues.get(k)!.push(v)
  }
  items.math.forEach((m, i) => put(mathKey(m.tex, m.display), math[i] ?? null))
  items.diagrams.forEach((d, i) => put(diagramKey(d.lang, d.code), diagrams[i] ?? null))
  const take = (k: string) => {
    const q = queues.get(k)
    // a second rendering pass (or an unexpected order) reuses the last result
    return q && q.length > 1 ? q.shift()! : (q?.[0] ?? null)
  }
  return {
    math: (tex, display) => take(mathKey(tex, display)) ?? defaultRenderers.math(tex, display),
    diagram: (lang, code) => take(diagramKey(lang, code)) ?? defaultRenderers.diagram(lang, code),
  }
}

export function renderMarkdown(source: string, opts: RenderOptions = {}): Rendered {
  const { meta, body: rest } = splitFrontMatter(source)
  const r = { ...defaultRenderers, ...opts.renderers }
  const x = syntax(docLang(meta, opts.lang))
  const plain = !opts.renderers && !opts.imageSrc
  const key = JSON.stringify(x)
  let md = plain ? cache.get(key) : undefined
  if (!md) {
    md = createMd(r, x, opts.imageSrc)
    if (plain) cache.set(key, md)
  }
  const env: { headings?: Heading[] } = {}
  const body = md.render(rest, env)
  const headings = env.headings ?? []
  const yamlTitle = typeof meta.title === 'string' || typeof meta.title === 'number' ? String(meta.title) : ''
  const title = yamlTitle || headings.find((h) => h.level === 1)?.text || ''
  return { body, headings, meta, title }
}
