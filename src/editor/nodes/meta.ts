// YAML front matter: `---` on the first line of the file up to a closing `---` or `...`.
// Shown as `pre.md-meta-block` holding only the lines between the fences (no CodeMirror).
// Fault tolerant: the content is never parsed here, invalid YAML stays as written.

import type { NodeSpec } from 'prosemirror-model'
import { TextSelection, type Command } from 'prosemirror-state'
import { cid } from '../schema'

export function metaBlockSpec(): NodeSpec {
  return {
    group: 'block',
    content: 'text*',
    marks: '',
    code: true,
    // open/close: the fence lines as written (close null: new block, written as `---`)
    attrs: { sid: { default: null }, open: { default: '---' }, close: { default: '---' } },
    toDOM: () => ['pre', { cid: cid(), mdtype: 'meta_block', class: 'md-meta-block md-end-block', spellcheck: 'false' }, 0],
  }
}

/** `---` + Enter in the first block of the document starts the front matter. */
export const enterMeta: Command = (state, dispatch) => {
  const { $from, empty } = state.selection
  const T = state.schema.nodes
  if (!empty || $from.depth !== 1 || $from.index(0) !== 0 || $from.parent.type !== T.paragraph) return false
  if ($from.parent.textContent !== '---' || $from.parentOffset !== 3) return false
  if (dispatch) {
    const nodes = [T.meta_block.create()]
    if (state.doc.childCount === 1) nodes.push(T.paragraph.create())
    const tr = state.tr.replaceWith(0, $from.after(), nodes)
    tr.setSelection(TextSelection.create(tr.doc, 1))
    dispatch(tr.scrollIntoView())
  }
  return true
}

/** Menu: YAML front matter. Jumps into an existing one, else creates it at the top. */
export const insertMeta: Command = (state, dispatch) => {
  const T = state.schema.nodes
  const first = state.doc.firstChild
  if (dispatch) {
    const tr = state.tr
    if (first?.type !== T.meta_block) tr.insert(0, T.meta_block.create())
    tr.setSelection(TextSelection.create(tr.doc, 1))
    dispatch(tr.scrollIntoView())
  }
  return true
}
