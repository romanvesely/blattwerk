// ProseMirror document -> markdown source.
//
// Every node that still equals its original (and sits in the same context) is written
// back as its exact original lines. Only changed or new nodes are written from the
// document, in the file's own style. Containers (quotes, lists, list items, tables)
// that changed re-emit their unchanged children verbatim.

import type { Node } from 'prosemirror-model'
import { schema } from './schema'
import { prefs } from './nodes/options'
import { ctxKey, childChain, splitRow, type CtxEntry, type Orig, type Session } from './parse'

/** abs: original line incl. line ending, already carrying all prefixes; rel: new line without prefixes and EOL */
type Line = { abs: true; s: string } | { abs: false; s: string }
const abs = (s: string): Line => ({ abs: true, s })
const rel = (s: string): Line => ({ abs: false, s })

class Writer {
  /** sid -> the node that owns the original (first equal node, else first in document order) */
  owner = new Map<number, Node>()

  constructor(readonly session: Session) {}

  claim(doc: Node) {
    const seen = new Map<number, Node[]>()
    doc.descendants((n) => {
      const sid = n.attrs.sid
      if (typeof sid === 'number' && this.session.orig.has(sid)) {
        if (!seen.has(sid)) seen.set(sid, [])
        seen.get(sid)!.push(n)
      }
      return true
    })
    for (const [sid, nodes] of seen) {
      const o = this.session.orig.get(sid)!
      this.owner.set(sid, nodes.find((n) => n.eq(o.node)) ?? nodes[0])
    }
  }

  origOf(n: Node): Orig | undefined {
    const sid = n.attrs.sid
    if (typeof sid !== 'number' || this.owner.get(sid) !== n) return undefined
    return this.session.orig.get(sid)
  }

  /** children of a container with their gaps, then the container's tail */
  children(parent: Node, chain: CtxEntry[], tail: string[] | undefined, blankBetween: boolean): Line[] {
    const out: Line[] = []
    let prev: Node | null = null
    parent.forEach((child, _, k) => {
      const o = this.origOf(child)
      const cc = childChain(chain, k)
      const sameCtx = !!o && o.ctx === ctxKey(cc)
      const prevSid = prev ? (prev.attrs.sid ?? -2) : -1
      if (o && sameCtx && o.prevSid === prevSid) out.push(...o.gap.map(abs))
      else if (k > 0) {
        const gap = o && sameCtx ? o.gap : []
        if (blankBetween && !gap.some((l) => l.trim() === '')) out.push(rel(''))
        out.push(...gap.map(abs))
      }
      out.push(...this.node(child, cc, o, sameCtx, parent))
      prev = child
    })
    if (tail) out.push(...tail.map(abs))
    return out
  }

  node(n: Node, chain: CtxEntry[], o: Orig | undefined, sameCtx: boolean, parent: Node): Line[] {
    if (o && sameCtx && n.eq(o.node)) return o.lines.map(abs)
    const T = schema.nodes
    const st = this.session.style
    const own = (item: boolean) => [...chain, { sid: n.attrs.sid ?? -2, item, first: true }]
    // a changed text leaf in its old place keeps what its ancestors wrote before each line
    const keepPrefix = (ls: string[]): Line[] =>
      ls.map((l, i) =>
        o?.prefix && sameCtx && i < o.prefix.length
          ? abs(o.prefix[i] + l + (/\r?\n$/.exec(o.lines[i])?.[0] ?? ''))
          : rel(l),
      )
    const textLines = () => keepPrefix(n.textContent.split('\n'))
    switch (n.type) {
      case T.paragraph:
      case T.html_block:
      case T.ref_def:
        return textLines()
      case T.heading:
        if (n.attrs.setext) return keepPrefix([...n.textContent.split('\n'), n.attrs.setext])
        // a changed `#Title` (loose mode) is written with the blank
        return keepPrefix(n.textContent.replace(/^( {0,3}#{1,6})(?=[^#\s])/, '$1 ').split('\n'))
      case T.math_block:
        return [rel('$$'), ...n.textContent.split('\n').map(rel), rel('$$')]
      case T.horizontal_rule:
        return [rel(n.attrs.markup)]
      case T.code_block: {
        if (n.attrs.fence === null) return n.textContent.split('\n').map((l) => rel(l === '' ? '' : '    ' + l))
        // an empty fence is written with one empty line; a fence inside the code makes ours longer
        const body = n.textContent.split('\n')
        let fence = n.attrs.fence as string
        const inner = body.map((l) => new RegExp(`^ {0,3}(\\${fence[0]}{${fence.length},})`).exec(l)?.[1].length ?? 0)
        const longer = Math.max(...inner) >= fence.length
        if (longer) fence = fence[0].repeat(Math.max(...inner) + 1)
        const keepOpen = !longer && n.attrs.open != null && o && o.node.attrs.info === n.attrs.info
        const open = keepOpen ? n.attrs.open : fence + n.attrs.info
        const close = (!longer && n.attrs.close) || (n.attrs.open && !longer ? /^ */.exec(n.attrs.open)![0] + fence : fence)
        return [rel(open), ...body.map(rel), rel(close)]
      }
      case T.blockquote: {
        const q = o?.quote ?? st.quote
        const inner = this.children(n, own(false), o?.tail, true)
        return inner.map((l) => (l.abs ? l : rel(l.s === '' ? q.trimEnd() : q + l.s)))
      }
      case T.bullet_list:
      case T.ordered_list:
        return this.children(n, own(false), o?.tail, !n.attrs.tight)
      case T.list_item:
        return this.listItem(n, o, own(true), parent)
      case T.table:
        return this.table(n, o, own(false))
      case T.meta_block:
        return [rel(n.attrs.open), ...(n.content.size ? n.textContent.split('\n') : []).map(rel), rel(n.attrs.close)]
      case T.toc:
        return [rel(n.attrs.markup)]
    }
    return textLines()
  }

  listItem(n: Node, o: Orig | undefined, chain: CtxEntry[], list: Node): Line[] {
    let marker = o?.marker
    let indent = o?.indent
    if (marker === undefined) {
      marker = this.newMarker(n, list)
      // continuation lines and sub-blocks: the marker width, or the chosen width when wider
      indent = ' '.repeat(Math.max(marker.length, prefs.editor.indentSize))
    }
    const inner = this.children(n, chain, o?.tail, !list.attrs.tight)
    return inner.map((l, i) => {
      if (l.abs) return l
      if (i === 0) return rel(l.s === '' ? marker!.trimEnd() : marker + l.s)
      return rel(l.s === '' ? '' : indent + l.s)
    })
  }

  /** marker for a new list item: copy a sibling's style, numbering continues */
  newMarker(item: Node, list: Node): string {
    const st = this.session.style
    let index = 0
    list.forEach((c, _, k) => {
      if (c === item) index = k
    })
    const ordered = list.type === schema.nodes.ordered_list
    // nearest sibling before (or after) with an original marker
    let sample: { marker: string; k: number } | undefined
    for (let d = 1; d < list.childCount && !sample; d++) {
      for (const k of [index - d, index + d]) {
        if (k < 0 || k >= list.childCount) continue
        const so = this.session.orig.get(list.child(k).attrs.sid)
        if (so?.marker !== undefined) {
          sample = { marker: so.marker, k }
          break
        }
      }
    }
    if (!ordered) {
      const m = sample?.marker.trimEnd()
      const spacing = sample ? sample.marker.slice(sample.marker.trimEnd().length) || ' ' : ' '
      return (m ?? list.attrs.bullet ?? st.bullet) + spacing
    }
    if (sample) {
      const m = /^(\s*)(\d+)([.)])(\s*)/.exec(sample.marker)
      if (m) return m[1] + (Number(m[2]) + index - sample.k) + m[3] + (m[4] || ' ')
    }
    return `${list.attrs.start + index}${list.attrs.delim ?? st.orderedDelim} `
  }

  table(n: Node, o: Orig | undefined, chain: CtxEntry[]): Line[] {
    const rows: Node[] = []
    n.descendants((r) => {
      if (r.type === schema.nodes.table_row) rows.push(r)
      return r.type !== schema.nodes.table_row
    })
    const head = rows[0]
    const headOrig = this.origOf(head)
    const style = { lead: headOrig?.lead ?? '|', trail: headOrig?.trail ?? '|' }
    if (!o) return this.newTable(rows)
    const out: Line[] = []
    rows.forEach((row, k) => {
      const ro = this.origOf(row)
      const cc = childChain(chain, k)
      if (ro && ro.ctx === ctxKey(cc) && row.eq(ro.node)) out.push(abs(ro.lines[0]))
      else out.push(rel(this.row(row, ro, style)))
      if (k === 0) {
        const origCols = o ? o.node.firstChild!.firstChild!.childCount : -1
        if (o?.delim && origCols === head.childCount) out.push(abs(sameAligns(o.node, head) ? o.delim : realign(o.delim, head)))
        else {
          const cells: string[] = []
          head.forEach((c) => {
            const a = c.attrs.align
            cells.push(a === 'left' ? ' :--- ' : a === 'right' ? ' ---: ' : a === 'center' ? ' :---: ' : ' --- ')
          })
          out.push(rel(style.lead + cells.join('|') + style.trail))
        }
      }
    })
    if (o?.tail) out.push(...o.tail.map(abs))
    return out
  }

  /** A table written from scratch: columns padded to equal width, at least four dashes. */
  newTable(rows: Node[]): Line[] {
    const text = rows.map((r) => {
      const cells: string[] = []
      r.forEach((c) => cells.push(c.textContent.replace(/(^|[^\\])\|/g, '$1\\|')))
      return cells
    })
    const width = text[0].map((_, c) => Math.max(4, ...text.map((r) => [...(r[c] ?? '')].length)))
    const line = (cells: string[]) => '| ' + cells.map((t, c) => t + ' '.repeat(width[c] - [...t].length)).join(' | ') + ' |'
    const delim = rows[0].content.content.map((cell, c) => {
      const w = width[c]
      const a = cell.attrs.align
      return a === 'left' ? ':' + '-'.repeat(w - 1) : a === 'right' ? '-'.repeat(w - 1) + ':' : a === 'center' ? ':' + '-'.repeat(w - 2) + ':' : '-'.repeat(w)
    })
    return [rel(line(text[0])), rel(line(delim)), ...text.slice(1).map((r) => rel(line(r)))]
  }

  row(row: Node, ro: Orig | undefined, style: { lead: string; trail: string }): string {
    const cells: string[] = []
    row.forEach((cell, _, c) => {
      const t = cell.textContent.replace(/(^|[^\\])\|/g, '$1\\|')
      const raw = ro?.cells?.[c]
      if (raw === undefined) cells.push(' ' + t + ' ')
      else if (raw.trim() === cell.textContent) cells.push(raw)
      else {
        const lead = /^\s*/.exec(raw)![0] || (raw ? ' ' : '')
        const hadTrail = /\s$/.test(raw) || raw === ''
        const pad = hadTrail ? Math.max(1, raw.length - lead.length - t.length) : 0
        cells.push(lead + t + ' '.repeat(pad))
      }
    })
    return (ro?.lead ?? style.lead) + cells.join('|') + (ro?.extra ?? '') + (ro?.trail ?? style.trail)
  }
}

const alignsOf = (row: Node) => row.content.content.map((c) => c.attrs.align)
const sameAligns = (table: Node, head: Node) => alignsOf(table.firstChild!.firstChild!).join() === alignsOf(head).join()

/** The original delimiter row (prefixes and line ending included) with new colons; every cell keeps its width. */
function realign(delim: string, head: Node): string {
  const al = alignsOf(head)
  let c = 0
  return delim.replace(/:?-+:?/g, (core) => {
    const a = al[c++]
    const n = Math.max(3, core.length)
    return a === 'left' ? ':' + '-'.repeat(n - 1) : a === 'right' ? '-'.repeat(n - 1) + ':' : a === 'center' ? ':' + '-'.repeat(n - 2) + ':' : '-'.repeat(n)
  })
}

export function serialize(doc: Node, session: Session): string {
  const w = new Writer(session)
  w.claim(doc)
  const lines = w.children(doc, [], session.root.tail, true)
  const eol = session.style.eol
  let out = ''
  for (const l of lines) {
    if (out && !out.endsWith('\n')) out += eol // an original last line without line ending got a successor
    out += l.abs ? l.s : l.s + eol
  }
  // newly written end without line ending, except after code, table or raw HTML: line ending plus blank line
  // (not after such a block pasted at the end and unchanged since)
  if (!session.finalEol && lines.length && !lines[lines.length - 1].abs && out.endsWith(eol)) {
    const last = doc.lastChild?.type
    const T = schema.nodes
    const block = last === T.code_block || last === T.table || last === T.html_block || last === T.math_block || last === T.meta_block
    if (block && doc.lastChild !== session.pastedEnd) out += eol
    else out = out.slice(0, -eol.length)
  }
  return out
}
