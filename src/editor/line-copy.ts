// Ctrl+C / Ctrl+X without a selection copy or cut the whole line with the cursor
// (option editor.copyWholeLine, off by default). A line is the line of the
// text block between its line breaks; a block of one line is cut as a whole block. Only
// text/plain (the Markdown source of the line) goes to the clipboard.

import { Plugin, type EditorState, type Transaction } from 'prosemirror-state'
import type { EditorView } from 'prosemirror-view'
import { schema } from './schema'
import { prefs } from './nodes/options'

/** The line around the cursor: offsets in the text block, and whether it is the block's only line. */
function lineAt(state: EditorState): { from: number; to: number; text: string; only: boolean } | null {
  const { $from, empty } = state.selection
  if (!empty || !$from.parent.isTextblock || $from.parent.type.spec.code) return null
  const text = $from.parent.textContent
  const off = $from.parentOffset
  const a = text.lastIndexOf('\n', off - 1) + 1
  const nl = text.indexOf('\n', off)
  const b = nl < 0 ? text.length : nl
  return { from: a, to: b, text: text.slice(a, b), only: a === 0 && b === text.length }
}

/** Remove the line: one line of several with its line break, else the block (a lone block or a cell only empties). */
function cutLine(state: EditorState, line: NonNullable<ReturnType<typeof lineAt>>): Transaction {
  const { $from } = state.selection
  const start = $from.start()
  const tr = state.tr
  if (!line.only) {
    // with the break after it, the last line with the one before it
    if (line.to < $from.parent.content.size) tr.delete(start + line.from, start + line.to + 1)
    else tr.delete(start + line.from - 1, start + line.to)
    return tr
  }
  const cell = $from.parent.type === schema.nodes.table_cell || $from.parent.type === schema.nodes.table_header
  // the outermost ancestor that holds nothing else goes with the block
  let d = $from.depth
  while (d > 1 && $from.node(d - 1).childCount === 1) d--
  if (cell || (d === 1 && state.doc.childCount === 1)) return tr.delete(start, start + $from.parent.content.size)
  return tr.delete($from.before(d), $from.after(d))
}

function handle(view: EditorView, event: ClipboardEvent, cut: boolean): boolean {
  if (!prefs.editor.copyWholeLine || !event.clipboardData) return false
  const line = lineAt(view.state)
  if (!line) return false
  event.preventDefault()
  event.clipboardData.clearData()
  event.clipboardData.setData('text/plain', line.text)
  if (cut && view.editable) view.dispatch(cutLine(view.state, line).scrollIntoView().setMeta('uiEvent', 'cut'))
  return true
}

export const lineCopyPlugin = new Plugin({
  props: {
    handleDOMEvents: {
      copy: (view, e) => handle(view, e, false),
      cut: (view, e) => handle(view, e, true),
    },
  },
})
