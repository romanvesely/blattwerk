// Markdown source -> ProseMirror document plus a Session that remembers the exact
// source of every block, list item, quote child and table row.

import type { Token } from 'markdown-it'
import { Node } from 'prosemirror-model'
import { schema } from './schema'
import { md } from './md'
import type { Refs } from './inline'
import { TOC } from './nodes/toc'
import { prefs } from './nodes/options'

export interface Orig {
  node: Node
  /** index of the node's first source line */
  line: number
  /** exact source lines of the node, each with its line ending */
  lines: string[]
  /** exact lines between the previous sibling (or container start) and this node */
  gap: string[]
  /** sid of the previous sibling, -1 if first */
  prevSid: number
  /** context key: ancestors and first-child flags (see ctxKey) */
  ctx: string
  /** text leaf: what ancestors wrote before each line (markers, indent, `>`) */
  prefix?: string[]
  /** container: lines after its last child */
  tail?: string[]
  /** list item: first-line prefix relative to the parent (e.g. "- ", "1. ") and continuation indent */
  marker?: string
  indent?: string
  /** blockquote prefix as written on its first line ("> " or ">") */
  quote?: string
  /** table row: cells as written between pipes, leading/trailing pipe parts, cells beyond the header */
  cells?: string[]
  lead?: string
  trail?: string
  extra?: string
  /** table: delimiter row (absolute line) */
  delim?: string
}

export interface Style {
  eol: string
  /** headings written new by the editor (levels 1 and 2; deeper ones are always `#`) */
  heading: 'atx' | 'setext'
  bullet: string
  orderedDelim: string
  fence: string
  quote: string
  em: string
  strong: string
}

export interface Session {
  orig: Map<number, Orig>
  /** gap/tail of the document itself */
  root: { tail: string[] }
  style: Style
  refs: Refs | undefined
  /** the source ended with a line ending (an empty source does not, so new files start without one) */
  finalEol: boolean
  /** last block as pasted (Smart Paste): a newly written end gets no blank line after it */
  pastedEnd?: Node
}

export interface CtxEntry {
  sid: number
  item: boolean
  first: boolean
}

export const ctxKey = (chain: CtxEntry[]) => chain.map((e) => e.sid + (e.item && e.first ? '^' : '')).join('/')

/** Context of child k of a container whose own chain (incl. itself) is `chain`. */
export const childChain = (chain: CtxEntry[], k: number) => chain.map((e) => ({ ...e, first: e.first && k === 0 }))

export function splitLines(src: string): string[] {
  return src.match(/[^\n]*\n|[^\n]+$/g) ?? []
}
export const stripEol = (s: string) => s.replace(/\r?\n$/, '')
const leadingSpaces = (s: string) => /^ */.exec(s)![0].length

/** How many leading whitespace chars make up `width` columns (tabs to multiples of 4). */
function indentCut(line: string, width: number): { n: number; full: boolean } {
  let col = 0
  let n = 0
  while (col < width && n < line.length && (line[n] === ' ' || line[n] === '\t')) {
    col = line[n] === '\t' ? col + 4 - (col % 4) : col + 1
    n++
  }
  return { n, full: col >= width }
}
export const isBlank = (s: string) => /^[ \t]*\r?\n?$/.test(s)

const text = (s: string) => (s ? [schema.text(s)] : [])

function closeIndex(tokens: Token[], i: number): number {
  const open = tokens[i]
  if (open.nesting !== 1) return i
  let depth = 0
  for (let j = i; j < tokens.length; j++) {
    if (tokens[j].level === open.level) {
      if (tokens[j].nesting === 1) depth++
      else if (tokens[j].nesting === -1 && --depth === 0) return j
    }
  }
  throw new Error('unclosed ' + open.type)
}

/** Split a table row at unescaped pipes (same rule as markdown-it). */
export function splitRow(line: string): { lead: string; cells: string[]; trail: string } {
  const parts: string[] = []
  let last = 0
  for (let i = 0; i < line.length; i++) {
    if (line[i] === '|' && line[i - 1] !== '\\') {
      parts.push(line.slice(last, i))
      last = i + 1
    }
  }
  parts.push(line.slice(last))
  let lead = ''
  let trail = ''
  if (parts.length > 1 && parts[0].trim() === '') lead = parts.shift()! + '|'
  if (parts.length > 1 && parts[parts.length - 1].trim() === '') trail = '|' + parts.pop()!
  return { lead, cells: parts, trail }
}

const TEXT_LEAVES = new Set(['paragraph', 'heading', 'html_block', 'ref_def', 'footnote_def'])

class Parser {
  sid = 0
  orig = new Map<number, Orig>()
  constructor(
    readonly tokens: Token[],
    readonly lines: string[],
  ) {}

  /**
   * Build the children in tokens [from, to) of a container covering lines [start, end).
   * `rest` holds each line with all ancestor prefixes removed; `chain` is the container's context.
   */
  children(from: number, to: number, start: number, end: number, rest: string[], chain: CtxEntry[], top = false) {
    const nodes: Node[] = []
    let cursor = start
    let prev = -1
    let k = 0
    const add = (node: Node, a: number, b: number, gap: string[], extra: Partial<Orig> = {}) => {
      if (TEXT_LEAVES.has(node.type.name)) {
        extra.prefix = this.lines.slice(a, b).map((l, i) => {
          const full = stripEol(l)
          return full.slice(0, full.length - rest[a + i].length)
        })
      }
      this.orig.set(node.attrs.sid, {
        node, line: a, lines: this.lines.slice(a, b), gap, prevSid: prev, ctx: ctxKey(childChain(chain, k)), ...extra,
      })
      prev = node.attrs.sid
      nodes.push(node)
      k++
    }
    const gapUpTo = (a: number) => {
      // top level: non-blank lines outside any token are link reference definitions
      let gapStart = cursor
      if (top) {
        let i = cursor
        while (i < a) {
          if (isBlank(this.lines[i])) {
            i++
            continue
          }
          let j = i
          while (j < a && !isBlank(this.lines[j])) j++
          const node = schema.nodes.ref_def.create({ sid: this.sid++ }, text(rest.slice(i, j).join('\n')))
          add(node, i, j, this.lines.slice(gapStart, i))
          gapStart = i = j
        }
      }
      const gap = this.lines.slice(gapStart, a)
      cursor = a
      return gap
    }
    for (let i = from; i < to; i++) {
      const t = this.tokens[i]
      const end2 = closeIndex(this.tokens, i)
      if (!t.map) {
        i = end2
        continue
      }
      const [a, b] = t.map
      const gap = gapUpTo(a)
      const id = this.sid++
      const myChain = childChain(chain, k)
      const { node, extra } = this.block(i, end2, a, b, rest, myChain, id)
      add(node, a, b, gap, extra)
      cursor = b
      i = end2
    }
    const tailGap = gapUpTo(end)
    return { nodes, tail: tailGap }
  }

  block(i: number, end: number, a: number, b: number, rest: string[], chain: CtxEntry[], id: number): { node: Node; extra: Partial<Orig> } {
    const t = this.tokens[i]
    const T = schema.nodes
    const raw = rest.slice(a, b)
    const sid = id
    switch (t.type) {
      case 'paragraph_open':
        // a top-level paragraph that is only `[toc]` is the table of contents
        if (!chain.length && raw.length === 1 && TOC.test(raw[0])) return { node: T.toc.create({ sid, markup: raw[0] }), extra: {} }
        return { node: T.paragraph.create({ sid }, text(raw.join('\n'))), extra: {} }
      case 'front_matter':
        return {
          node: T.meta_block.create({ sid, open: raw[0], close: raw[raw.length - 1] }, text(raw.slice(1, -1).join('\n'))),
          extra: {},
        }
      case 'footnote_def':
        return { node: T.footnote_def.create({ sid }, text(raw.join('\n'))), extra: {} }
      case 'heading_open': {
        const level = Number(t.tag.slice(1))
        if (t.markup.startsWith('#')) return { node: T.heading.create({ sid, level }, text(raw.join('\n'))), extra: {} }
        return {
          node: T.heading.create({ sid, level, setext: raw[raw.length - 1] }, text(raw.slice(0, -1).join('\n'))),
          extra: {},
        }
      }
      case 'fence': {
        const fence = t.markup
        const last = raw[raw.length - 1]
        const closed = raw.length > 1 && new RegExp(`^ {0,3}${fence[0] === '`' ? '`' : '~'}{${fence.length},}[ \\t]*$`).test(last)
        return {
          node: T.code_block.create(
            { sid, info: t.info, fence, open: raw[0], close: closed ? last : null },
            text(t.content.replace(/\n$/, '')),
          ),
          extra: {},
        }
      }
      case 'code_block':
        return { node: T.code_block.create({ sid, fence: null }, text(t.content.replace(/\n$/, ''))), extra: {} }
      case 'math_block':
        return { node: T.math_block.create({ sid }, text(t.content)), extra: {} }
      case 'hr':
        return { node: T.horizontal_rule.create({ sid, markup: raw[0] }), extra: {} }
      case 'html_block':
        return { node: T.html_block.create({ sid }, text(raw.join('\n'))), extra: {} }
      case 'blockquote_open': {
        const inner = rest.slice()
        let quote = '>'
        for (let l = a; l < b; l++) {
          const m = /^ {0,3}> ?/.exec(rest[l])
          if (!m) continue
          if (l === a) quote = m[0].trimStart()
          inner[l] = rest[l].slice(m[0].length)
        }
        const kids = this.children(i + 1, end, a, b, inner, [...chain, { sid, item: false, first: true }])
        return { node: T.blockquote.create({ sid }, kids.nodes), extra: { tail: kids.tail, quote } }
      }
      case 'bullet_list_open':
      case 'ordered_list_open': {
        const paras = this.tokens.slice(i, end).filter((x) => x.type === 'paragraph_open' && x.level === t.level + 2)
        const tight = !paras.length || paras.some((x) => x.hidden)
        const kids = this.children(i + 1, end, a, b, rest, [...chain, { sid, item: false, first: true }])
        const node =
          t.type === 'bullet_list_open'
            ? T.bullet_list.create({ sid, bullet: t.markup, tight }, kids.nodes)
            : T.ordered_list.create({ sid, start: Number(t.attrGet('start') ?? 1), delim: t.markup, tight }, kids.nodes)
        return { node, extra: { tail: kids.tail } }
      }
      case 'list_item_open': {
        const inner = rest.slice()
        const first = rest[a]
        const m = /^([ \t]*)([-+*]|\d{1,9}[.)])/.exec(first)!
        const after = first.slice(m[0].length)
        let spaces = leadingSpaces(after)
        if (after.trim() === '') spaces = Math.min(spaces, 1)
        else if (spaces >= 5) spaces = 1
        const marker = first.slice(0, m[0].length + spaces)
        const width = after.trim() === '' ? m[0].length + 1 : marker.length
        inner[a] = first.slice(marker.length)
        let indent: string | undefined
        for (let l = a + 1; l < b; l++) {
          const cut = indentCut(rest[l], width)
          if (indent === undefined && cut.full && rest[l].trim()) indent = rest[l].slice(0, cut.n)
          inner[l] = rest[l].slice(cut.n)
        }
        const kids = this.children(i + 1, end, a, b, inner, [...chain, { sid, item: true, first: true }])
        let nodes = kids.nodes
        if (!nodes.length) nodes = [T.paragraph.create()]
        return {
          node: T.list_item.create({ sid }, nodes),
          extra: { tail: kids.tail, marker, indent: indent ?? ' '.repeat(width) },
        }
      }
      case 'table_open':
        return this.table(i, end, a, b, rest, chain, sid)
      default: {
        // unknown block: keep as raw html-like block
        return { node: T.html_block.create({ sid }, text(raw.join('\n'))), extra: {} }
      }
    }
  }

  table(i: number, end: number, a: number, b: number, rest: string[], chain: CtxEntry[], sid: number) {
    const T = schema.nodes
    const aligns: (string | null)[] = []
    const rowTokens: Token[] = []
    for (let j = i + 1; j < end; j++) {
      const t = this.tokens[j]
      if (t.type === 'tr_open') rowTokens.push(t)
      if (t.type === 'th_open') {
        const style = t.attrGet('style')
        aligns.push(style ? String(style).replace('text-align:', '') : null)
      }
    }
    const tableChain = [...chain, { sid, item: false, first: true }]
    const cols = aligns.length
    const rows: Node[] = []
    let prev = -1
    rowTokens.forEach((t, k) => {
      const line = t.map![0]
      const { lead, cells, trail } = splitRow(rest[line])
      const own = cells.slice(0, cols)
      const extraCells = cells.slice(cols)
      const cellType = k === 0 ? T.table_header : T.table_cell
      const content = Array.from({ length: cols }, (_, c) =>
        cellType.create({ align: aligns[c] }, text((own[c] ?? '').trim())),
      )
      const rowSid = this.sid++
      const row = T.table_row.create({ sid: rowSid }, content)
      this.orig.set(rowSid, {
        node: row, line, lines: [this.lines[line]], gap: [], prevSid: prev, ctx: ctxKey(childChain(tableChain, k)),
        lead, trail, cells: own, extra: extraCells.length ? '|' + extraCells.join('|') : '',
      })
      prev = rowSid
      rows.push(row)
    })
    const last = rowTokens[rowTokens.length - 1].map![1]
    const node = T.table.create({ sid }, [T.table_head.create(null, rows[0]), T.table_body.create(null, rows.slice(1))])
    return { node, extra: { delim: this.lines[a + 1], tail: this.lines.slice(last, b) } }
  }
}

function count<T>(items: T[]): T | undefined {
  const m = new Map<T, number>()
  for (const x of items) m.set(x, (m.get(x) ?? 0) + 1)
  let best: T | undefined
  let n = 0
  for (const [k, v] of m) if (v > n) [best, n] = [k, v]
  return best
}

/**
 * The file's own style. Heading style, bullet, ordered delimiter and fence come from the file
 * when it has such blocks, else from the preferences, read at the time they are used.
 */
function detectStyle(source: string, tokens: Token[]): Style {
  const crlf = (source.match(/\r\n/g) ?? []).length
  const lf = (source.match(/\n/g) ?? []).length - crlf
  const inline = tokens.flatMap((t) => t.children ?? [])
  const heading = count(
    tokens.filter((t) => t.type === 'heading_open').map((t) => (t.markup.startsWith('#') ? 'atx' : 'setext') as Style['heading']),
  )
  const bullet = count(tokens.filter((t) => t.type === 'bullet_list_open').map((t) => t.markup))
  const orderedDelim = count(tokens.filter((t) => t.type === 'ordered_list_open').map((t) => t.markup))
  const fence = count(tokens.filter((t) => t.type === 'fence').map((t) => t.markup[0].repeat(3)))
  return {
    eol: crlf > lf ? '\r\n' : '\n',
    get heading() {
      return heading ?? prefs.markdown.headingStyle
    },
    get bullet() {
      return bullet ?? prefs.markdown.bullet
    },
    get orderedDelim() {
      return orderedDelim ?? prefs.markdown.orderedDelim
    },
    get fence() {
      return fence ?? prefs.markdown.fence
    },
    quote: count(
      tokens.filter((t) => t.type === 'blockquote_open').map((t) => (/^ {0,3}>( ?)/.exec(source.split('\n')[t.map![0]]) ?? [, ' '])[1] ? '> ' : '>'),
    ) ?? '> ',
    em: count(inline.filter((t) => t.type === 'em_open').map((t) => t.markup)) ?? '*',
    strong: count(inline.filter((t) => t.type === 'strong_open').map((t) => t.markup)) ?? '**',
  }
}

export function parse(source: string): { doc: Node; session: Session } {
  const lines = splitLines(source)
  const env: { references?: Refs } = {}
  const tokens = md.parse(source, env)
  const p = new Parser(tokens, lines)
  const rest = lines.map(stripEol)
  const { nodes, tail } = p.children(0, tokens.length, 0, lines.length, rest, [], true)
  const blocks = nodes.length ? nodes : [schema.nodes.paragraph.create()]
  return {
    doc: schema.nodes.doc.create(null, blocks),
    session: {
      orig: p.orig,
      root: { tail },
      style: detectStyle(source, tokens),
      refs: env.references,
      finalEol: source.endsWith('\n'),
    },
  }
}
