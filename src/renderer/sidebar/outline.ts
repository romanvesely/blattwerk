// Outline of the document: headings as a flat list and as a tree.

import type { Node } from 'prosemirror-model'
import { headingRange } from '../../editor/decorations'
import { plain } from '../../main/files/plain'

export interface Heading {
  level: number
  text: string
  /** position of the heading node in the document */
  pos: number
}

export interface OutlineNode extends Heading {
  children: OutlineNode[]
}

export function headingText(src: string, setext: boolean): string {
  let s = src
  if (!setext) {
    const h = headingRange(s)
    if (h) s = s.slice(h.open[1], h.close ? h.close[0] : s.length)
  }
  return plain(s)
}

export function collectHeadings(doc: Node): Heading[] {
  const out: Heading[] = []
  doc.descendants((n, pos) => {
    if (n.type.name === 'heading') {
      out.push({ level: n.attrs.level, text: headingText(n.textContent, !!n.attrs.setext), pos })
      return false
    }
    // headings only count at the top level and inside containers; never inside textblocks
    return !n.isTextblock
  })
  return out
}

/** Nest headings: each one becomes a child of the nearest preceding heading with a lower level. */
export function buildTree(list: Heading[]): OutlineNode[] {
  const root: OutlineNode[] = []
  const stack: OutlineNode[] = []
  for (const h of list) {
    const node: OutlineNode = { ...h, children: [] }
    while (stack.length && stack[stack.length - 1].level >= h.level) stack.pop()
    ;(stack.length ? stack[stack.length - 1].children : root).push(node)
    stack.push(node)
  }
  return root
}

/** Keep nodes whose text contains `q` (case-insensitive) and their ancestors. */
export function filterTree(nodes: OutlineNode[], q: string): OutlineNode[] {
  const needle = q.trim().toLowerCase()
  if (!needle) return nodes
  const walk = (list: OutlineNode[]): OutlineNode[] =>
    list.flatMap((n) => {
      const kids = walk(n.children)
      return n.text.toLowerCase().includes(needle) || kids.length ? [{ ...n, children: kids }] : []
    })
  return walk(nodes)
}

/** Index of the heading the reader is in: the last one starting at or above `y` (document coordinates). */
export function currentIndex(tops: number[], y: number): number {
  let cur = -1
  for (let i = 0; i < tops.length; i++) {
    if (tops[i] <= y) cur = i
    else break
  }
  return cur
}
