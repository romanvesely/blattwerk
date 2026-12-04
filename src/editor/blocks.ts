// Block editing: markdown typed at the start of a paragraph becomes
// a quote or list, Enter finishes rules and table rows, list items split, indent and
// outdent, blocks move up and down. All of it works on the document; the markdown
// text itself is written by the serializer.

import { Plugin, TextSelection, type Command, type EditorState, type Transaction } from 'prosemirror-state'
import { Fragment, type Node, type NodeType, type ResolvedPos } from 'prosemirror-model'
import type { EditorView } from 'prosemirror-view'
import { schema } from './schema'
import { splitRow, type Style } from './parse'
import { prefs } from './nodes/options'
import { taskMarker } from './decorations'

const T = schema.nodes
const isList = (n: Node) => n.type === T.bullet_list || n.type === T.ordered_list

/** Depth of the nearest list item around the cursor, -1 if none. */
function itemDepth($pos: ResolvedPos): number {
  for (let d = $pos.depth; d > 0; d--) if ($pos.node(d).type === T.list_item) return d
  return -1
}

const newList = (like: Node, items: Node | Node[]) =>
  like.type === T.ordered_list
    ? T.ordered_list.create({ start: 1, delim: like.attrs.delim, tight: true }, items)
    : T.bullet_list.create({ bullet: like.attrs.bullet, tight: true }, items)

function wrapParagraph(tr: Transaction, pos: number, wrappers: { type: NodeType; attrs?: Record<string, unknown> }[]): boolean {
  const range = tr.doc.resolve(pos).blockRange()
  if (!range) return false
  tr.wrap(range, wrappers.map((w) => ({ type: w.type, attrs: w.attrs ?? null })))
  return true
}

/** `> `, `- `, `* `, `+ `, `1. ` typed at the start of a paragraph. */
export const blockInput = new Plugin({
  props: {
    handleTextInput(view: EditorView, from: number, to: number, text: string): boolean {
      if (text !== ' ' || from !== to) return false
      const { state } = view
      const $from = state.doc.resolve(from)
      if ($from.parent.type !== T.paragraph) return false
      const before = $from.parent.textContent.slice(0, $from.parentOffset)
      let wrappers: { type: NodeType; attrs?: Record<string, unknown> }[] | null = null
      const ordered = /^(\d{1,9})([.)])$/.exec(before)
      if (before === '>') wrappers = [{ type: T.blockquote }]
      else if (/^[-*+]$/.test(before)) wrappers = [{ type: T.bullet_list, attrs: { bullet: before, tight: true } }, { type: T.list_item }]
      else if (ordered)
        wrappers = [{ type: T.ordered_list, attrs: { start: Number(ordered[1]), delim: ordered[2], tight: true } }, { type: T.list_item }]
      if (!wrappers) return false
      const tr = state.tr.delete($from.start(), from)
      if (!wrapParagraph(tr, tr.mapping.map(from), wrappers)) return false
      view.dispatch(tr.scrollIntoView())
      return true
    },
  },
})

const HR = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/

/** Enter in a paragraph that is a rule (`---`, `***`) or a table row (`| a | b |`). */
export const enterBlock: Command = (state, dispatch) => {
  const { $from, empty } = state.selection
  if (!empty || $from.parent.type !== T.paragraph || $from.parentOffset !== $from.parent.content.size) return false
  const text = $from.parent.textContent
  const pos = $from.before()
  const end = $from.after()
  if (HR.test(text)) {
    if (dispatch) {
      const tr = state.tr.replaceWith(pos, end, [T.horizontal_rule.create({ markup: text.trim() }), T.paragraph.create()])
      tr.setSelection(TextSelection.create(tr.doc, pos + 2))
      dispatch(tr.scrollIntoView())
    }
    return true
  }
  if (/^\s*\|.*\|\s*$/.test(text) && !text.includes('\n') && itemDepth($from) < 0) {
    const { cells } = splitRow(text.trim())
    if (!cells.length) return false
    if (dispatch) {
      const head = T.table_row.create(null, cells.map((c) => T.table_header.create(null, c.trim() ? schema.text(c.trim()) : null)))
      const row = T.table_row.create(null, cells.map(() => T.table_cell.create()))
      const table = T.table.create(null, [T.table_head.create(null, head), T.table_body.create(null, row)])
      const tr = state.tr.replaceWith(pos, end, table)
      // table > body > row > cell: first cell of the new row
      tr.setSelection(TextSelection.create(tr.doc, pos + 1 + head.nodeSize + 2 + 3))
      dispatch(tr.scrollIntoView())
    }
    return true
  }
  return false
}

/** Enter in a list item: a new item (tasks get `[ ] `), an empty item leaves the list. */
export const splitItem: Command = (state, dispatch) => {
  const { $from, empty } = state.selection
  if (!empty || $from.depth < 2 || $from.node(-1).type !== T.list_item || $from.parent.type !== T.paragraph) return false
  const task = $from.index(-1) === 0 ? taskMarker($from.parent.textContent) : null
  const rest = $from.parent.textContent.slice(task ? task.end : 0)
  if (rest === '' && $from.node(-1).childCount === 1) return liftItem(state, dispatch, true)
  if (dispatch) {
    const tr = state.tr.split($from.pos, 2, [{ type: T.list_item }, { type: T.paragraph }])
    if (task) tr.insertText('[ ] ', tr.selection.from)
    dispatch(tr.scrollIntoView())
  }
  return true
}

/** Shift+Tab: the item moves one level out; at the top level it leaves the list. */
export function liftItem(state: EditorState, dispatch?: (tr: Transaction) => void, dropTask = false): boolean {
  const { $from } = state.selection
  const d = itemDepth($from)
  if (d < 0) return false
  if (!dispatch) return true
  let item = $from.node(d)
  const list = $from.node(d - 1)
  const index = $from.index(d - 1)
  const listPos = $from.before(d - 1)
  let offset = $from.pos - $from.start(d)
  if (dropTask) {
    const first = item.firstChild!
    const task = taskMarker(first.textContent)
    if (task) {
      const text = first.textContent.slice(task.end)
      item = item.copy(item.content.replaceChild(0, first.copy(text ? Fragment.from(schema.text(text)) : Fragment.empty)))
      offset = Math.max(1, offset - task.end)
    }
  }
  const items = (a: number, b: number) => {
    const out: Node[] = []
    for (let i = a; i < b; i++) out.push(list.child(i))
    return out
  }
  const before = items(0, index)
  const after = items(index + 1, list.childCount)
  const tr = state.tr
  if (d >= 3 && $from.node(d - 2).type === T.list_item) {
    // nested: the item follows its parent item; the items after it become its own sub-list
    const outer = $from.node(d - 2)
    const outerPos = $from.before(d - 2)
    const at = $from.index(d - 2)
    const kids: Node[] = []
    outer.forEach((c, _, i) => {
      if (i !== at) kids.push(c)
      else if (before.length) kids.push(list.copy(Fragment.from(before)))
    })
    const newOuter = outer.copy(Fragment.from(kids))
    const moved = after.length ? item.copy(item.content.addToEnd(list.copy(Fragment.from(after)))) : item
    tr.replaceWith(outerPos, outerPos + outer.nodeSize, [newOuter, moved])
    tr.setSelection(TextSelection.create(tr.doc, outerPos + newOuter.nodeSize + 1 + offset))
  } else {
    // top level: the item's blocks stand between the two halves of the list
    const nodes: Node[] = []
    if (before.length) nodes.push(list.copy(Fragment.from(before)))
    const start = listPos + (before.length ? nodes[0].nodeSize : 0)
    item.forEach((c) => nodes.push(c))
    if (after.length) nodes.push(list.copy(Fragment.from(after)))
    tr.replaceWith(listPos, listPos + list.nodeSize, nodes)
    tr.setSelection(TextSelection.create(tr.doc, start + offset))
  }
  dispatch(tr.scrollIntoView())
  return true
}

/** Tab in a list item: it becomes the last child of the item before it. */
export const sinkItem: Command = (state, dispatch) => {
  const { $from } = state.selection
  const d = itemDepth($from)
  if (d < 0) return false
  const index = $from.index(d - 1)
  if (index === 0) return true // nothing to nest under; keep the focus in the editor
  if (dispatch) {
    const list = $from.node(d - 1)
    const item = $from.node(d)
    const prev = list.child(index - 1)
    const prevPos = $from.before(d) - prev.nodeSize
    const last = prev.lastChild!
    const newPrev =
      last.type === list.type
        ? prev.copy(prev.content.replaceChild(prev.childCount - 1, last.copy(last.content.addToEnd(item))))
        : prev.copy(prev.content.addToEnd(newList(list, item)))
    const offset = $from.pos - $from.start(d)
    const tr = state.tr.replaceWith(prevPos, $from.after(d), newPrev)
    // the item is the last one in the last list of newPrev: before its close, the list close and the item close
    const itemStart = prevPos + newPrev.nodeSize - 2 - item.nodeSize + 1
    tr.setSelection(TextSelection.create(tr.doc, itemStart + offset))
    dispatch(tr.scrollIntoView())
  }
  return true
}

/** Ctrl+Shift+] / Ctrl+Shift+[: paragraph into a bullet or ordered list, an item of that kind out of its list. */
export function toggleList(type: NodeType, style?: Pick<Style, 'bullet' | 'orderedDelim'>): Command {
  return (state, dispatch) => {
    const { $from } = state.selection
    const d = itemDepth($from)
    if (d > 0 && $from.node(d - 1).type === type) return liftItem(state, dispatch)
    if (!$from.parent.isTextblock || $from.parent.type.spec.code) return false
    // marker in the file's style, else the preference
    const bullet = style?.bullet ?? prefs.markdown.bullet
    const delim = style?.orderedDelim ?? prefs.markdown.orderedDelim
    const attrs = type === T.bullet_list ? { bullet, tight: true } : { start: 1, delim, tight: true }
    if (dispatch) {
      const tr = state.tr
      if (!wrapParagraph(tr, $from.pos, [{ type, attrs }, { type: T.list_item }])) return false
      dispatch(tr.scrollIntoView())
    }
    return true
  }
}

/** Ctrl+Shift+Q: the block into a quote, or out of the quote around it. */
export const toggleQuote: Command = (state, dispatch) => {
  const { $from } = state.selection
  if (!$from.parent.isTextblock || $from.parent.type.spec.code) return false
  const tr = state.tr
  if ($from.depth >= 2 && $from.node(-1).type === T.blockquote) {
    const range = $from.blockRange()
    if (!range) return false
    tr.lift(range, range.depth - 1)
  } else if (!wrapParagraph(tr, $from.pos, [{ type: T.blockquote }])) return false
  if (dispatch) dispatch(tr.scrollIntoView())
  return true
}

/** Tab in a table cell: on to the next cell. */
export const nextCell: Command = (state, dispatch) => {
  const { $from } = state.selection
  const cell = $from.parent.type === T.table_cell || $from.parent.type === T.table_header
  if (!cell) return false
  let tableDepth = $from.depth
  while (tableDepth > 0 && $from.node(tableDepth).type !== T.table) tableDepth--
  const next = TextSelection.findFrom(state.doc.resolve($from.after()), 1, true)
  if (!next || next.$from.depth < tableDepth || next.$from.before(tableDepth) !== $from.before(tableDepth)) return true
  if (dispatch) dispatch(state.tr.setSelection(TextSelection.create(state.doc, next.$from.end())).scrollIntoView())
  return true
}

/** Shift+Enter: a plain line break inside the block. */
export const lineBreak: Command = (state, dispatch) => {
  const { $from } = state.selection
  if (!$from.parent.isTextblock || $from.parent.type.spec.code) return false
  if ($from.parent.type === T.table_cell || $from.parent.type === T.table_header) return false
  if (dispatch) dispatch(state.tr.insertText('\n').scrollIntoView())
  return true
}

/** Alt+Up / Alt+Down: the block with the cursor (or its list item) swaps with its neighbour. */
export function moveBlock(dir: -1 | 1): Command {
  return (state, dispatch) => {
    const { $from } = state.selection
    let d = $from.depth
    if (d >= 2 && $from.node(d - 1).type === T.list_item) d--
    if (d < 1) return false
    const index = $from.index(d - 1)
    const parent = $from.node(d - 1)
    const other = index + dir
    if (other < 0 || other >= parent.childCount) return true
    if (dispatch) {
      const cur = $from.node(d)
      const curPos = $from.before(d)
      const nb = parent.child(other)
      const offset = $from.pos - curPos
      const tr = state.tr
      if (dir < 0) {
        const start = curPos - nb.nodeSize
        tr.replaceWith(start, curPos + cur.nodeSize, [cur, nb])
        tr.setSelection(TextSelection.create(tr.doc, start + offset))
      } else {
        tr.replaceWith(curPos, curPos + cur.nodeSize + nb.nodeSize, [nb, cur])
        tr.setSelection(TextSelection.create(tr.doc, curPos + nb.nodeSize + offset))
      }
      dispatch(tr.scrollIntoView())
    }
    return true
  }
}

/** Backspace right after a task marker removes the marker (and with it the checkbox). */
export const deleteTask: Command = (state, dispatch) => {
  const { $from, empty } = state.selection
  if (!empty || $from.depth < 2 || $from.node(-1).type !== T.list_item || $from.index(-1) !== 0) return false
  const task = taskMarker($from.parent.textContent)
  if (!task || $from.parentOffset !== task.end) return false
  if (dispatch) dispatch(state.tr.delete($from.start(), $from.start() + task.end))
  return true
}

/** The cursor never stands inside a task marker (it is hidden behind the checkbox). */
export const taskGuard = new Plugin({
  appendTransaction(_trs, _old, state) {
    const { $from, empty } = state.selection
    if (!empty || $from.depth < 2 || $from.node(-1).type !== T.list_item || $from.index(-1) !== 0) return null
    const task = taskMarker($from.parent.textContent)
    if (!task || $from.parentOffset >= task.end) return null
    return state.tr.setSelection(TextSelection.create(state.doc, $from.start() + task.end))
  },
})
