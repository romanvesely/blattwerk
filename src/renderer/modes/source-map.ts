// Cursor positions between the editor and the source code mode, through the source lines of the
// blocks: the Markdown is parsed again, every textblock finds its lines (its own or those of the
// nearest ancestor that has a source, e.g. the table row of a cell), and inside those lines the
// block's text lines are looked up one after another (markers, `>`, indentation and fences are
// skipped that way).

import type { Node } from 'prosemirror-model'
import { parse, type Session } from '../../editor/parse'

interface Block {
  node: Node
  /** position of the block's content start */
  start: number
  /** absolute index of the first source line and the lines themselves */
  line: number
  lines: string[]
  /** cells of one table row share the row's lines: search from this column on */
  from: number
}

const stripEol = (s: string) => s.replace(/\r?\n$/, '')
const blockText = (n: Node) => n.textBetween(0, n.content.size, undefined, (leaf) => (leaf.type.name.includes('break') ? '\n' : '￼'))

function blocks(doc: Node, session: Session): Block[] {
  const out: Block[] = []
  const walk = (n: Node, pos: number, src: { line: number; lines: string[] } | null) => {
    const o = n.attrs?.sid != null ? session.orig.get(n.attrs.sid) : undefined
    const here = o ? { line: o.line, lines: o.lines } : src
    if (n.isTextblock) {
      if (here) {
        const prev = out[out.length - 1]
        let from = 0
        if (prev && prev.lines === here.lines) {
          const last = placeLines(prev).at(-1)!
          from = last.col + last.text.length
        }
        out.push({ node: n, start: pos + 1, line: here.line, lines: here.lines, from })
      }
      return
    }
    n.forEach((c, off) => walk(c, pos + 1 + off, here))
  }
  doc.forEach((c, off) => walk(c, off, null))
  return out
}

/** For each text line of the block: index into block.lines and the column where it starts. */
function placeLines(b: Block): { src: number; col: number; text: string }[] {
  const textLines = blockText(b.node).split('\n')
  const out: { src: number; col: number; text: string }[] = []
  let j = 0
  for (const [i, t] of textLines.entries()) {
    const from = i === 0 ? b.from : 0
    let k = j
    while (k < b.lines.length && !stripEol(b.lines[k]).includes(t, k === 0 ? from : 0)) k++
    if (k >= b.lines.length) k = Math.min(j, b.lines.length - 1)
    const line = stripEol(b.lines[k] ?? '')
    const start = k === 0 ? from : 0
    const col = !t ? start : !start && line.endsWith(t) ? line.length - t.length : Math.max(start, line.indexOf(t, start))
    out.push({ src: k, col, text: t })
    j = Math.min(k + 1, b.lines.length - 1)
  }
  return out
}

function lineStarts(src: string): number[] {
  const starts = [0]
  for (let i = 0; i < src.length; i++) if (src[i] === '\n') starts.push(i + 1)
  return starts
}

/** Offset in `markdown` (the serialized `doc`) for the editor position `pos`. */
export function toSourceOffset(doc: Node, pos: number, markdown: string): number {
  const parsed = parse(markdown)
  // the textblocks of the current doc and of the reparsed doc correspond in order
  const ours: { node: Node; start: number }[] = []
  doc.descendants((n, p) => {
    if (n.isTextblock) {
      ours.push({ node: n, start: p + 1 })
      return false
    }
    return true
  })
  const theirs = blocks(parsed.doc, parsed.session)
  const starts = lineStarts(markdown)
  let k = ours.findIndex((b) => pos >= b.start && pos <= b.start + b.node.content.size)
  if (k < 0) k = ours.findIndex((b) => b.start > pos)
  if (k < 0) return markdown.length
  // reparsed list only holds blocks with a source; map by order of all textblocks
  const all: { node: Node; start: number }[] = []
  parsed.doc.descendants((n, p) => {
    if (n.isTextblock) {
      all.push({ node: n, start: p + 1 })
      return false
    }
    return true
  })
  const target = all[k]
  const b = target && theirs.find((x) => x.start === target.start)
  if (!b) return 0
  const offset = Math.max(0, Math.min(pos - ours[k].start, ours[k].node.content.size))
  const placed = placeLines(b)
  let rest = offset
  for (const l of placed) {
    if (rest <= l.text.length) return Math.min(markdown.length, starts[b.line + l.src] + l.col + rest)
    rest -= l.text.length + 1
  }
  const last = placed[placed.length - 1]
  return Math.min(markdown.length, starts[b.line + last.src] + last.col + last.text.length)
}

/** Editor position in `doc` (parsed from `markdown` with `session`) for a source line and column. */
export function fromSource(doc: Node, session: Session, line: number, ch: number): number {
  const list = blocks(doc, session)
  let best: { pos: number; col: number } | null = null
  // the first text line that contains the column wins (end of one cell before the next cell)
  let inside: number | null = null
  for (const b of list) {
    if (inside !== null) break
    if (line < b.line || line >= b.line + b.lines.length) continue
    const placed = placeLines(b)
    let textOff = 0
    for (const l of placed) {
      if (b.line + l.src === line) {
        if (ch >= l.col && ch <= l.col + l.text.length) {
          inside = b.start + textOff + ch - l.col
          break
        }
        if (l.col <= Math.max(ch, 0) && (!best || l.col >= best.col)) {
          best = { pos: b.start + textOff + Math.max(0, Math.min(ch - l.col, l.text.length)), col: l.col }
        }
      }
      textOff += l.text.length + 1
    }
    if (!best && b.line + placed[0].src > line) best = { pos: b.start, col: 0 } // fence or setext line before the text
  }
  if (inside !== null) return inside
  if (best) return best.pos
  // between blocks: start of the next block, else end of the last one
  const next = list.find((b) => b.line > line)
  if (next) return next.start
  const last = list[list.length - 1]
  return last ? last.start + last.node.content.size : 0
}

/** Line of the block that contains editor position `pos` (for scroll positions). */
export function blockLine(doc: Node, session: Session, pos: number): number | null {
  const b = blocks(doc, session).find((x) => pos >= x.start && pos <= x.start + x.node.content.size)
  return b ? b.line : null
}
