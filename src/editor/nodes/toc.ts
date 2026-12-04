// Table of contents: a paragraph `[toc]` (any case) becomes `div.md-toc` with one
// `span.md-toc-item` per heading, kept up to date on every change; a click jumps there.

import type { Node, NodeSpec } from 'prosemirror-model'
import { Plugin, TextSelection, type Command, type EditorState } from 'prosemirror-state'
import { Decoration, DecorationSet, type EditorView, type NodeView } from 'prosemirror-view'
import { cid } from '../schema'
import { headingRange } from '../decorations'
import { plain } from '../../main/files/plain'
import { t } from '../../i18n'

export const TOC = /^[ \t]*\[toc\][ \t]*$/i

export function tocSpec(): NodeSpec {
  return {
    group: 'block',
    atom: true,
    selectable: true,
    // markup: the line as written (`[toc]`, `[TOC]`)
    attrs: { sid: { default: null }, markup: { default: '[toc]' } },
    toDOM: () => ['div', { cid: cid(), mdtype: 'toc', class: 'md-toc md-end-block', tabindex: '-1', contenteditable: 'false' }],
  }
}

export interface TocEntry {
  level: number
  text: string
}

/** Headings of the document (top level and inside containers), with their visible text. */
export function tocEntries(doc: Node): TocEntry[] {
  const out: TocEntry[] = []
  doc.descendants((n) => {
    if (n.type.name === 'heading') {
      let s = n.textContent
      if (!n.attrs.setext) {
        const h = headingRange(s)
        if (h) s = s.slice(h.open[1], h.close ? h.close[0] : s.length)
      }
      out.push({ level: n.attrs.level, text: plain(s) })
      return false
    }
    return !n.isTextblock
  })
  return out
}

function headingPos(doc: Node, index: number): number | null {
  let k = 0
  let found: number | null = null
  doc.descendants((n, pos) => {
    if (found !== null) return false
    if (n.type.name === 'heading') {
      if (k++ === index) found = pos
      return false
    }
    return !n.isTextblock
  })
  return found
}

/** Gives every toc node the current heading list (the view redraws when it differs). */
export const tocPlugin = new Plugin({
  props: {
    decorations(state: EditorState) {
      let has = false
      state.doc.forEach((n) => (has ||= n.type.name === 'toc'))
      if (!has) return null
      const entries = tocEntries(state.doc)
      const decos: Decoration[] = []
      state.doc.forEach((n, pos) => {
        if (n.type.name === 'toc') decos.push(Decoration.node(pos, pos + n.nodeSize, {}, { toc: entries, key: JSON.stringify(entries) }))
      })
      return DecorationSet.create(state.doc, decos)
    },
  },
})

export function tocView(node: Node, view: EditorView, getPos: () => number | undefined, decorations: readonly Decoration[]): NodeView {
  const dom = document.createElement('div')
  dom.className = 'md-toc md-end-block'
  dom.setAttribute('cid', cid())
  dom.setAttribute('mdtype', 'toc')
  dom.setAttribute('tabindex', '-1')
  dom.setAttribute('spellcheck', 'false')
  dom.setAttribute('contenteditable', 'false')
  const tip = document.createElement('div')
  tip.className = 'md-toc-tooltip md-tooltip-hide'
  tip.appendChild(document.createElement('span'))
  const del = document.createElement('button')
  del.type = 'button'
  del.className = 'btn md-delete-toc'
  del.title = t('renderer.toc.delete')
  del.textContent = '×'
  del.addEventListener('mousedown', (e) => {
    e.preventDefault()
    const pos = getPos()
    if (pos === undefined) return
    const tr = view.state.tr.replaceWith(pos, pos + node.nodeSize, view.state.schema.nodes.paragraph.create())
    tr.setSelection(TextSelection.create(tr.doc, pos + 1))
    view.dispatch(tr)
    view.focus()
  })
  tip.appendChild(del)
  const content = document.createElement('p')
  content.className = 'md-toc-content'
  content.dataset.placeholder = t('renderer.toc.placeholder')
  content.setAttribute('role', 'list')
  dom.append(tip, content)

  let key = ''
  const render = (ds: readonly Decoration[]) => {
    const spec = ds.map((d) => (d as unknown as { spec: { toc?: TocEntry[]; key?: string } }).spec).find((s) => s.toc)
    if (!spec || spec.key === key) return
    key = spec.key!
    content.textContent = ''
    spec.toc!.forEach((e, i) => {
      const item = document.createElement('span')
      item.className = `md-toc-item md-toc-h${e.level}`
      item.setAttribute('role', 'listitem')
      item.dataset.ref = ''
      const a = document.createElement('a')
      a.className = 'md-toc-inner'
      a.textContent = e.text
      item.appendChild(a)
      item.addEventListener('mousedown', (ev) => {
        ev.preventDefault()
        const pos = headingPos(view.state.doc, i)
        if (pos === null) return
        const end = pos + 1 + view.state.doc.nodeAt(pos)!.content.size
        view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, end)).scrollIntoView())
        view.focus()
        ;(view.nodeDOM(pos) as HTMLElement | null)?.scrollIntoView?.({ block: 'start' })
      })
      content.appendChild(item)
    })
    // data-ref: the cid of the heading element, read once the whole document is drawn
    queueMicrotask(() => {
      const headings = view.dom.querySelectorAll('[mdtype=heading]')
      content.querySelectorAll<HTMLElement>('.md-toc-item').forEach((item, i) => (item.dataset.ref = headings[i]?.getAttribute('cid') ?? ''))
    })
  }
  render(decorations)
  dom.addEventListener('focusin', () => tip.classList.remove('md-tooltip-hide'))
  dom.addEventListener('focusout', () => tip.classList.add('md-tooltip-hide'))
  return {
    dom,
    update(next, ds) {
      if (next.type !== node.type) return false
      node = next
      render(ds)
      return true
    },
    selectNode() {
      dom.classList.add('ProseMirror-selectednode')
      tip.classList.remove('md-tooltip-hide')
    },
    deselectNode() {
      dom.classList.remove('ProseMirror-selectednode')
      tip.classList.add('md-tooltip-hide')
    },
    stopEvent: (e) => e.type === 'mousedown' && (e.target as HTMLElement).closest('.md-toc-item, .md-delete-toc') !== null,
    ignoreMutation: () => true,
  }
}

/** `[toc]` + Enter: the paragraph becomes the table of contents, a new paragraph follows. */
export const enterToc: Command = (state, dispatch) => {
  const { $from, empty } = state.selection
  const T = state.schema.nodes
  if (!empty || $from.parent.type !== T.paragraph || $from.parentOffset !== $from.parent.content.size) return false
  const text = $from.parent.textContent
  if (!TOC.test(text)) return false
  if (dispatch) {
    const pos = $from.before()
    const tr = state.tr.replaceWith(pos, $from.after(), [T.toc.create({ markup: text.trim() }), T.paragraph.create()])
    tr.setSelection(TextSelection.create(tr.doc, pos + 2))
    dispatch(tr.scrollIntoView())
  }
  return true
}

/** Menu: a table of contents before the block at the cursor. */
export const insertToc: Command = (state, dispatch) => {
  const { $from } = state.selection
  if (dispatch) {
    const pos = $from.depth ? $from.before(1) : 0
    dispatch(state.tr.insert(pos, state.schema.nodes.toc.create()).scrollIntoView())
  }
  return true
}
