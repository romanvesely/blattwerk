// Node views where the DOM has to differ from what node decorations can do.

import type { Node } from 'prosemirror-model'
import type { Decoration, NodeView } from 'prosemirror-view'
import { cid } from './schema'

/** Table cell: th/td with the content in `span.td-span`, which (not the cell) is the focus block. */
export function cellView(node: Node, _view: unknown, _getPos: unknown, decorations: readonly Decoration[]): NodeView {
  const dom = document.createElement(node.type.name === 'table_header' ? 'th' : 'td')
  if (node.attrs.align) dom.style.textAlign = node.attrs.align
  const span = document.createElement('span')
  span.className = 'td-span'
  span.setAttribute('cid', cid())
  span.setAttribute('mdtype', 'table_cell')
  dom.appendChild(span)
  const sync = (ds: readonly Decoration[]) => span.classList.toggle('md-focus', ds.some((d) => (d as { spec: { focus?: boolean } }).spec.focus))
  sync(decorations)
  return {
    dom,
    contentDOM: span,
    update(next, ds) {
      if (next.type !== node.type || next.attrs.align !== node.attrs.align) return false
      node = next
      sync(ds)
      return true
    },
  }
}
