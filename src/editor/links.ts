// Links inside the document: which link sits at a position, and where an anchor `#slug` points.
// Anchors are computed on demand (headings carry no id): slug of the visible heading text,
// repeats get -1, -2 …, plus `<a name="…">` / `<a id="…">` in inline HTML and HTML blocks.

import type { Node } from 'prosemirror-model'
import { TextSelection, type EditorState } from 'prosemirror-state'
import type { EditorView } from 'prosemirror-view'
import { md } from './md'
import { parseInline, walkSpans, type InlineSpan, type Refs } from './inline'
import { headingRange, headingSlug, inlineRange } from './decorations'
import { defLayers } from './nodes/footnote'

/** Visible text of a heading: inline markdown rendered, tags dropped (same rule as the export). */
export function headingText(node: Node): string {
  let s = node.textContent
  if (!node.attrs.setext) {
    const h = headingRange(s)
    if (h) s = s.slice(h.open[1], h.close ? h.close[0] : s.length)
  }
  const [inline] = md.parseInline(s, {})
  return (inline?.children ?? [])
    .map((c) => (c.type === 'text' || c.type === 'code_inline' || c.type === 'math_inline' ? c.content : c.type === 'softbreak' ? ' ' : ''))
    .join('')
    .trim()
}

const HTML_ANCHOR = /<a\s[^>]*?\b(?:name|id)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/gi

/** Every anchor of the document in order: `pos` is the position before its block. */
export function documentAnchors(doc: Node): { id: string; pos: number; heading: boolean }[] {
  const out: { id: string; pos: number; heading: boolean }[] = []
  const seen = new Map<string, number>()
  doc.descendants((n, pos) => {
    if (n.type.name === 'heading') {
      const base = headingSlug(headingText(n))
      const k = seen.get(base) ?? 0
      seen.set(base, k + 1)
      out.push({ id: k ? `${base}-${k}` : base, pos, heading: true })
    }
    if (!n.isTextblock) return true
    const text = n.textContent
    if (text.includes('<') && n.type.name !== 'code_block' && n.type.name !== 'math_block') {
      for (const m of text.matchAll(HTML_ANCHOR)) out.push({ id: m[1] ?? m[2] ?? m[3], pos, heading: false })
    }
    return false
  })
  return out
}

/** Block position for `#anchor` (without `#`, may be percent-encoded), or null. */
export function findAnchor(doc: Node, anchor: string): number | null {
  let a = anchor.replace(/^#/, '')
  try {
    a = decodeURIComponent(a)
  } catch {
    // keep as written
  }
  const all = documentAnchors(doc)
  // exact first, then the anchor read as heading text (`#Some Target` finds `some-target`)
  const hit = all.find((x) => x.id === a) ?? all.find((x) => x.id.toLowerCase() === a.toLowerCase()) ?? all.find((x) => x.heading && x.id === headingSlug(a))
  return hit ? hit.pos : null
}

/** Cursor to the end of the block at `pos` and the block to the top of the window. */
export function jumpToBlock(view: EditorView, pos: number) {
  const node = view.state.doc.nodeAt(pos)
  if (!node) return
  const end = node.isTextblock ? pos + 1 + node.content.size : pos
  const sel = node.isTextblock ? TextSelection.create(view.state.doc, end) : TextSelection.near(view.state.doc.resolve(pos))
  view.dispatch(view.state.tr.setSelection(sel).scrollIntoView())
  view.focus()
  ;(view.nodeDOM(pos) as HTMLElement | null)?.scrollIntoView?.({ block: 'start' })
}

export function jumpToAnchor(view: EditorView, anchor: string): boolean {
  const pos = findAnchor(view.state.doc, anchor)
  if (pos === null) return false
  jumpToBlock(view, pos)
  return true
}

/** Link (inline, reference, autolink, bare address) whose source covers document position `pos`. */
export function linkAt(state: EditorState, pos: number, refs?: Refs): { href: string; from: number; to: number } | null {
  const $pos = state.doc.resolve(pos)
  const block = $pos.parent
  if (!block.isTextblock || block.type.spec.code) return null
  const start = $pos.start()
  const off = pos - start
  const text = block.textContent
  const range = block.type.name === 'footnote_def' ? defLayers(text, []) : block.type.name === 'ref_def' ? null : inlineRange(block)
  if (!range) return null
  const links: InlineSpan[] = []
  walkSpans(parseInline(text, range[0], range[1], refs), (s) => {
    if ((s.kind === 'link' || s.kind === 'autolink' || s.kind === 'url') && s.href && s.from <= off && off <= s.to) links.push(s)
  })
  // innermost wins; at a shared border the link that starts there
  const s = links.reverse().find((l) => off < l.to) ?? links[0]
  return s ? { href: s.href!, from: start + s.from, to: start + s.to } : null
}

/** Display form of a link address (percent-encoding undone where readable). */
export const linkText = (href: string) => md.normalizeLinkText(href)
