// Alerts: a quote whose first line is `[!NOTE]`, `[!TIP]`, `[!IMPORTANT]`, `[!WARNING]`
// or `[!CAUTION]`. Still a blockquote in the document (the source does not change);
// the view swaps the wrapper for `div.md-alert.md-alert-<type>` and decorations put the
// title (`span.md-alert-text…`) in front of the marker.

import type { Node } from 'prosemirror-model'
import { TextSelection, type Command, type EditorState } from 'prosemirror-state'
import { Decoration, type NodeView } from 'prosemirror-view'
import { cid } from '../schema'
import type { Layer } from '../decorations'
import { prefs } from './options'

export const ALERT_TYPES = ['note', 'tip', 'important', 'warning', 'caution'] as const
export type AlertType = (typeof ALERT_TYPES)[number]

const MARKER = /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\][ \t]*(?=\n|$)/i

/** Marker at the start of a paragraph's text: type and length (blanks after it included). */
export function alertMarker(text: string): { type: AlertType; end: number; mark: number } | null {
  const m = MARKER.exec(text)
  if (!m) return null
  return { type: m[1].toLowerCase() as AlertType, end: m[0].length, mark: m[0].trimEnd().length }
}

/** Type of an alert quote, null for a plain quote. */
export function alertType(quote: Node): AlertType | null {
  if (!prefs.markdown.alerts) return null
  const first = quote.firstChild
  if (quote.type.name !== 'blockquote' || first?.type.name !== 'paragraph') return null
  return alertMarker(first.textContent)?.type ?? null
}

/** Quote view: `blockquote` or `div.md-alert`, rebuilt when the kind changes. */
export function quoteView(node: Node): NodeView {
  const type = alertType(node)
  const dom = document.createElement(type ? 'div' : 'blockquote')
  dom.setAttribute('cid', cid())
  dom.setAttribute('mdtype', 'blockquote')
  if (type) dom.className = `md-alert md-alert-${type}`
  return {
    dom,
    contentDOM: dom,
    update: (next) => next.type === node.type && alertType(next) === type && ((node = next), true),
  }
}

// Small line icons of our own (24-unit grid, stroke in currentColor).
const ICONS: Record<AlertType, string> = {
  note: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>',
  tip: '<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z"/>',
  important: '<path d="M4 5h16v11H9l-5 4z"/><path d="M12 8v4M12 14.5v.5"/>',
  warning: '<path d="M12 3 2 20h20z"/><path d="M12 10v4M12 17v.5"/>',
  caution: '<path d="M8 3h8l5 5v8l-5 5H8l-5-5V8z"/><path d="M12 8v5M12 16v.5"/>',
}

function titleWidget(type: AlertType) {
  return () => {
    const wrap = document.createElement('span')
    wrap.className = `md-alert-text md-alert-text-${type}`
    wrap.setAttribute('md-inline', '')
    wrap.setAttribute('contenteditable', 'false')
    const box = document.createElement('span')
    box.className = 'md-alert-text-container'
    box.dataset.text = type
    box.innerHTML =
      `<svg viewBox="0 0 24 24" version="1.1" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" ` +
      `stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICONS[type]}</svg>`
    wrap.appendChild(box)
    return wrap
  }
}

/**
 * Decorations of the title line in an alert's first paragraph: the title widget and the
 * marker as `span.md-alert-text > span.md-meta.md-after.md-content`, hidden unless the
 * cursor is on it. Returns where the inline text starts.
 */
export function alertTitle(text: string, start: number, shown: boolean, layers: Layer[], decos: Decoration[]): number | null {
  const m = alertMarker(text)
  if (!m) return null
  decos.push(Decoration.widget(start, titleWidget(m.type), { side: -1, key: 'alert:' + m.type, ignoreSelection: true }))
  layers.push(
    { from: 0, to: m.mark, attrs: { nodeName: 'span', class: `md-alert-text md-alert-text-${m.type}`, 'md-inline': '' } },
    { from: 0, to: m.mark, raw: true, attrs: { nodeName: 'span', class: 'md-meta md-after md-content' + (shown ? '' : ' md-hidden') } },
  )
  return m.end
}

/** The paragraph at the cursor is the title of an alert (first child of an alert quote). */
function titleAt(state: EditorState) {
  const { $from } = state.selection
  if ($from.depth < 2 || $from.index(-1) !== 0 || $from.node(-1).type.name !== 'blockquote') return null
  const m = alertMarker($from.parent.textContent)
  return m ? { m, $from } : null
}

/**
 * Enter at the end of a title line with nothing after it: the title counts as an empty
 * line, so the cursor leaves the quote into a new paragraph after it.
 */
export const enterAlert: Command = (state, dispatch) => {
  const t = titleAt(state)
  if (!t || !state.selection.empty) return false
  const { m, $from } = t
  const quote = $from.node(-1)
  if ($from.parent.textContent.length !== m.end || $from.parentOffset < m.mark || quote.childCount !== 1) return false
  if (dispatch) {
    const after = $from.after(-1)
    const tr = state.tr.insert(after, state.schema.nodes.paragraph.create())
    tr.setSelection(TextSelection.create(tr.doc, after + 1))
    dispatch(tr.scrollIntoView())
  }
  return true
}

/** Menu: the block at the cursor into an alert of `type` (or another type), or back to a plain quote. */
export function setAlert(type: AlertType | null): Command {
  return (state, dispatch) => {
    const { $from } = state.selection
    const T = state.schema.nodes
    if (!$from.parent.isTextblock || $from.parent.type.spec.code) return false
    let qd = -1
    for (let d = $from.depth - 1; d > 0; d--) if ($from.node(d).type === T.blockquote) qd = d
    if (!dispatch) return true
    const tr = state.tr
    const marker = type ? `[!${type.toUpperCase()}]` : ''
    if (qd > 0) {
      const quote = $from.node(qd)
      const first = quote.firstChild!
      const firstPos = $from.before(qd) + 1
      const m = first.type === T.paragraph ? alertMarker(first.textContent) : null
      if (m) {
        // replace or drop the marker line
        const cut = type ? m.mark : Math.min(first.textContent.length, m.end + 1)
        if (type) tr.insertText(marker, firstPos + 1, firstPos + 1 + cut)
        else tr.delete(firstPos + 1, firstPos + 1 + cut)
      } else if (type) {
        if (first.type === T.paragraph) tr.insertText(marker + '\n', firstPos + 1)
        else tr.insert(firstPos, T.paragraph.create(null, state.schema.text(marker)))
      }
    } else {
      if (!type) return false
      const range = $from.blockRange()
      if (!range) return false
      tr.wrap(range, [{ type: T.blockquote }])
      const p = tr.doc.resolve(tr.mapping.map($from.pos)).start()
      if ($from.parent.type === T.paragraph) tr.insertText(marker + '\n', p)
      else tr.insert(p - 1, T.paragraph.create(null, state.schema.text(marker)))
    }
    tr.setSelection(TextSelection.near(tr.doc.resolve(tr.mapping.map($from.pos))))
    dispatch(tr.scrollIntoView())
    return true
  }
}
