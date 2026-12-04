// Menu commands on whole blocks: delete the block, select it, insert an empty paragraph
// before or after it. "The block" is the textblock with the cursor, or the table, TOC or
// rule it belongs to.

import type { ResolvedPos } from 'prosemirror-model'
import { NodeSelection, TextSelection, type Command, type EditorState } from 'prosemirror-state'

/** Depth of the block the cursor stands in (tables count as one block). */
function blockDepth($pos: ResolvedPos): number {
  for (let d = 1; d <= $pos.depth; d++) if ($pos.node(d).type.name === 'table') return d
  return $pos.parent.isTextblock ? $pos.depth : $pos.depth + 1
}

function current(state: EditorState): { pos: number; end: number; depth: number } | null {
  const sel = state.selection
  if (sel instanceof NodeSelection) return { pos: sel.from, end: sel.to, depth: sel.$from.depth + 1 }
  const { $from } = sel
  const d = blockDepth($from)
  if (d < 1 || d > $from.depth) return null
  return { pos: $from.before(d), end: $from.after(d), depth: d }
}

/** Deletes the block; a container left empty by it (list item, list, quote) goes with it. */
export const deleteBlock: Command = (state, dispatch) => {
  const cur = current(state)
  if (!cur) return false
  const $pos = state.doc.resolve(cur.pos)
  let depth = cur.depth
  let { pos, end } = cur
  while (depth > 1 && $pos.node(depth - 1).childCount === 1) {
    depth--
    pos = $pos.before(depth)
    end = $pos.after(depth)
  }
  if (dispatch) {
    const tr = state.tr.delete(pos, end)
    if (tr.doc.childCount === 0) tr.insert(0, state.schema.nodes.paragraph.create())
    tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(pos, tr.doc.content.size)), 1))
    dispatch(tr.scrollIntoView())
  }
  return true
}

/** Selects the whole text of the block (atoms such as TOC or rule as node). */
export const selectBlock: Command = (state, dispatch) => {
  const cur = current(state)
  if (!cur) return false
  const node = state.doc.nodeAt(cur.pos)!
  if (dispatch) {
    const sel = node.isTextblock
      ? TextSelection.create(state.doc, cur.pos + 1, cur.end - 1)
      : node.isAtom
        ? NodeSelection.create(state.doc, cur.pos)
        : TextSelection.between(state.doc.resolve(cur.pos + 1), state.doc.resolve(cur.end - 1))
    dispatch(state.tr.setSelection(sel).scrollIntoView())
  }
  return true
}

/** An empty paragraph right before or after the block; the cursor goes into it. */
export function insertParagraph(after: boolean): Command {
  return (state, dispatch) => {
    const cur = current(state)
    if (!cur) return false
    if (dispatch) {
      const at = after ? cur.end : cur.pos
      const tr = state.tr.insert(at, state.schema.nodes.paragraph.create())
      tr.setSelection(TextSelection.create(tr.doc, at + 1))
      dispatch(tr.scrollIntoView())
    }
    return true
  }
}
