// Table tools: toolbar `.ty-table-edit` in the figure of the table with the cursor
// (size by grid or numbers, alignment per column, delete), a context menu for rows and
// columns, keys (Ctrl+Enter, Ctrl+Shift+Backspace, Alt+arrows) and the insert dialog (Ctrl+T).
//
// Rows keep their identity when rows are added, removed or moved, so unchanged rows are
// written back as they were. Changing the columns rewrites the whole table in the padded
// style of new tables.

import type { Node, Schema } from 'prosemirror-model'
import { Plugin, PluginKey, TextSelection, type Command, type EditorState, type Transaction } from 'prosemirror-state'
import { Decoration, DecorationSet, type EditorView, type NodeView } from 'prosemirror-view'
import { cid } from '../schema'
import { t, type Key } from '../../i18n'

export type Align = 'left' | 'center' | 'right' | null

interface At {
  table: Node
  pos: number
  /** 0 = header row, 1… = body rows */
  row: number
  col: number
}

/** The table around the cursor and the cell the cursor is in. */
export function tableAt(state: EditorState): At | null {
  const { $from } = state.selection
  for (let d = $from.depth; d > 0; d--) {
    if ($from.node(d).type.name !== 'table') continue
    if ($from.depth < d + 3) return { table: $from.node(d), pos: $from.before(d), row: 0, col: 0 }
    const section = $from.index(d) // 0 head, 1 body
    const row = section === 0 ? 0 : $from.index(d + 1) + 1
    return { table: $from.node(d), pos: $from.before(d), row, col: $from.index(d + 2) }
  }
  return null
}

export const tableRows = (table: Node): Node[] => {
  const rows: Node[] = [table.child(0).child(0)]
  table.child(1).forEach((r) => rows.push(r))
  return rows
}

const aligns = (table: Node): Align[] => {
  const out: Align[] = []
  table.child(0).child(0).forEach((c) => out.push(c.attrs.align))
  return out
}

function cellText(schema: Schema, s: string) {
  return s ? schema.text(s) : null
}

/** A table from rows: row nodes are reused as they are (keeping their identity), text arrays become new rows. */
function build(schema: Schema, sid: unknown, rows: (Node | string[])[], al: Align[]): Node {
  const T = schema.nodes
  const made = rows.map((r, k) => {
    if (!Array.isArray(r)) {
      if (k === 0 && r.firstChild!.type === T.table_header) return r
      if (k > 0 && r.firstChild!.type === T.table_cell) return r
      const texts: string[] = []
      r.forEach((c) => texts.push(c.textContent))
      r = texts
    }
    const type = k === 0 ? T.table_header : T.table_cell
    return T.table_row.create(null, (r as string[]).map((t, c) => type.create({ align: al[c] ?? null }, cellText(schema, t))))
  })
  return T.table.create({ sid }, [T.table_head.create(null, made[0]), T.table_body.create(null, made.slice(1))])
}

const texts = (row: Node) => {
  const out: string[] = []
  row.forEach((c) => out.push(c.textContent))
  return out
}

/** Position of the start of cell (r, c) content in a table at `pos`. */
export function cellStart(table: Node, pos: number, r: number, c: number): number {
  let p = pos + 1 // inside table
  if (r === 0) p += 1 // inside head
  else {
    p += table.child(0).nodeSize + 1 // inside body
    for (let k = 1; k < r; k++) p += table.child(1).child(k - 1).nodeSize
  }
  const row = r === 0 ? table.child(0).child(0) : table.child(1).child(r - 1)
  p += 1 // inside row
  for (let k = 0; k < c; k++) p += row.child(k).nodeSize
  return p + 1
}

function replaceTable(state: EditorState, at: At, table: Node, r: number, c: number): Transaction {
  const tr = state.tr.replaceWith(at.pos, at.pos + at.table.nodeSize, table)
  const rr = Math.max(0, Math.min(r, table.child(1).childCount))
  const cc = Math.max(0, Math.min(c, table.child(0).child(0).childCount - 1))
  const start = cellStart(table, at.pos, rr, cc)
  const cell = tr.doc.resolve(start).parent
  return tr.setSelection(TextSelection.create(tr.doc, start + cell.content.size))
}

function tableCommand(fn: (at: At, state: EditorState) => Transaction | null | false): Command {
  return (state, dispatch) => {
    const at = tableAt(state)
    if (!at) return false
    const tr = fn(at, state)
    if (tr === false) return false
    if (tr && dispatch) dispatch(tr.scrollIntoView())
    return true
  }
}

/** New empty row above or below the cursor row (below the header for the header row). */
export const addRow = (below: boolean) =>
  tableCommand((at, state) => {
    const rows: (Node | string[])[] = tableRows(at.table)
    const n = at.table.child(0).child(0).childCount
    const index = at.row === 0 ? 1 : below ? at.row + 1 : at.row
    rows.splice(index, 0, Array(n).fill(''))
    const table = build(state.schema, at.table.attrs.sid, rows, aligns(at.table))
    const tr = state.tr.replaceWith(at.pos, at.pos + at.table.nodeSize, table)
    return tr.setSelection(TextSelection.create(tr.doc, cellStart(table, at.pos, index, 0)))
  })

/** Deletes the cursor row; the header row stays. */
export const deleteRow = tableCommand((at, state) => {
  if (at.row === 0) return null
  const rows = tableRows(at.table)
  rows.splice(at.row, 1)
  const table = build(state.schema, at.table.attrs.sid, rows, aligns(at.table))
  return replaceTable(state, at, table, Math.min(at.row, rows.length - 1), at.col)
})

/** Moves the cursor row up or down among the body rows. */
export const moveRow = (dir: -1 | 1) =>
  tableCommand((at, state) => {
    const other = at.row + dir
    const rows = tableRows(at.table)
    if (at.row === 0 || other < 1 || other >= rows.length) return null
    ;[rows[at.row], rows[other]] = [rows[other], rows[at.row]]
    const table = build(state.schema, at.table.attrs.sid, rows, aligns(at.table))
    return replaceTable(state, at, table, other, at.col)
  })

/** Column changes: the table is written anew (padded), so its identity is dropped. */
function withColumns(at: At, state: EditorState, edit: (rows: string[][], al: Align[]) => void, r: number, c: number) {
  const rows = tableRows(at.table).map(texts)
  const al = aligns(at.table)
  edit(rows, al)
  if (!rows[0].length) return deleteTableTr(state, at)
  return replaceTable(state, at, build(state.schema, null, rows, al), r, c)
}

export const addCol = (right: boolean) =>
  tableCommand((at, state) => {
    const index = right ? at.col + 1 : at.col
    return withColumns(at, state, (rows, al) => {
      rows.forEach((r) => r.splice(index, 0, ''))
      al.splice(index, 0, null)
    }, at.row, index)
  })

export const deleteCol = tableCommand((at, state) =>
  withColumns(at, state, (rows, al) => {
    rows.forEach((r) => r.splice(at.col, 1))
    al.splice(at.col, 1)
  }, at.row, at.col - 1 < 0 ? 0 : Math.min(at.col, at.table.child(0).child(0).childCount - 2)),
)

export const moveCol = (dir: -1 | 1) =>
  tableCommand((at, state) => {
    const other = at.col + dir
    if (other < 0 || other >= at.table.child(0).child(0).childCount) return null
    const swap = <T>(a: T[]) => ([a[at.col], a[other]] = [a[other], a[at.col]])
    return withColumns(at, state, (rows, al) => {
      rows.forEach(swap)
      swap(al)
    }, at.row, other)
  })

/** Alignment of column `col` (default: the cursor column); the same value again removes it. */
export const setAlign = (align: Align, col?: number) =>
  tableCommand((at, state) => {
    const c = col ?? at.col
    const al = aligns(at.table)
    const next = al[c] === align ? null : align
    const tr = state.tr
    // only the cells' attributes change: rows keep their source, only the delimiter row is rewritten
    tableRows(at.table).forEach((_, r) => {
      const p = cellStart(at.table, at.pos, r, c) - 1
      tr.setNodeMarkup(p, undefined, { align: next })
    })
    return tr
  })

/** Rows (header included) and columns: cells are added or cut at the end. */
export const resizeTable = (rowCount: number, colCount: number) =>
  tableCommand((at, state) => {
    rowCount = Math.max(1, Math.floor(rowCount))
    colCount = Math.max(1, Math.floor(colCount))
    const n = at.table.child(0).child(0).childCount
    if (colCount === n) {
      const rows: (Node | string[])[] = tableRows(at.table).slice(0, rowCount)
      while (rows.length < rowCount) rows.push(Array(n).fill(''))
      return replaceTable(state, at, build(state.schema, at.table.attrs.sid, rows, aligns(at.table)), at.row, at.col)
    }
    return withColumns(at, state, (rows, al) => {
      rows.splice(rowCount)
      while (rows.length < rowCount) rows.push([])
      for (const r of rows) {
        r.splice(colCount)
        while (r.length < colCount) r.push('')
      }
      al.splice(colCount)
      while (al.length < colCount) al.push(null)
    }, at.row, at.col)
  })

function deleteTableTr(state: EditorState, at: At): Transaction {
  const tr = state.tr.replaceWith(at.pos, at.pos + at.table.nodeSize, state.schema.nodes.paragraph.create())
  return tr.setSelection(TextSelection.create(tr.doc, at.pos + 1))
}

export const deleteTable = tableCommand((at, state) => deleteTableTr(state, at))

/** A new table (`rows` including the header) after the block at the cursor, or in place of an empty paragraph. */
export function insertTable(rowCount: number, colCount: number): Command {
  return (state, dispatch) => {
    const { $from } = state.selection
    if (tableAt(state)) return false
    const rows = Array.from({ length: Math.max(2, rowCount) }, () => Array(Math.max(1, colCount)).fill(''))
    const table = build(state.schema, null, rows, [])
    if (dispatch) {
      const empty = $from.parent.type.name === 'paragraph' && $from.parent.content.size === 0
      const top = $from.depth ? 1 : 0
      const pos = empty ? $from.before() : top ? $from.after(top) : state.doc.content.size
      const tr = empty ? state.tr.replaceWith(pos, $from.after(), table) : state.tr.insert(pos, table)
      tr.setSelection(TextSelection.create(tr.doc, cellStart(table, pos, 0, 0)))
      dispatch(tr.scrollIntoView())
    }
    return true
  }
}

// --- view: toolbar, focus, context menu ---------------------------------------------------------

const focusKey = new PluginKey('tableFocus')

interface Focus {
  row: number
  col: number
  aligns: Align[]
  rows: number
  cols: number
}

/** Marks the table with the cursor (the view shows its toolbar) and blocks keys while the insert dialog is open. */
export const tablePlugin = new Plugin({
  key: focusKey,
  // loading another document closes an open popup or dialog
  view: () => ({ destroy: () => popup?.close() }),
  props: {
    decorations(state) {
      const at = tableAt(state)
      if (!at) return null
      const focus: Focus = {
        row: at.row, col: at.col, aligns: aligns(at.table), rows: at.table.child(1).childCount + 1, cols: at.table.child(0).child(0).childCount,
      }
      return DecorationSet.create(state.doc, [
        Decoration.node(at.pos, at.pos + at.table.nodeSize, {}, { tableFocus: focus, key: JSON.stringify(focus) }),
      ])
    },
    handleKeyDown: (view, e) => {
      if (!modalOpen(view)) return false
      // Enter confirms the insert dialog even while the editor still has the focus
      if (e.key === 'Enter') dialogs.get(view)!.querySelector<HTMLButtonElement>('.btn-primary')!.click()
      return true
    },
    handleTextInput: (view) => modalOpen(view),
  },
})

const ALIGN_LABEL = { left: 'renderer.table.alignLeft', center: 'renderer.table.alignCenter', right: 'renderer.table.alignRight' } as const

// small line icons of our own (24-unit grid, stroke in currentColor)
const ICON: Record<string, string> = {
  resize: '<rect x="3" y="4" width="18" height="16" rx="1"/><path d="M3 9.5h18M3 15h18M9 4v16M15 4v16"/>',
  left: '<path d="M4 6h16M4 10h10M4 14h16M4 18h10"/>',
  center: '<path d="M4 6h16M7 10h10M4 14h16M7 18h10"/>',
  right: '<path d="M4 6h16M10 10h10M4 14h16M10 18h10"/>',
  more: '<path d="M6 12h.01M12 12h.01M18 12h.01" stroke-width="3"/>',
  delete: '<path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13"/>',
}

function button(cls: string, title: string, icon: string, run: () => void) {
  const b = document.createElement('span')
  b.className = 'md-table-btn ' + cls
  b.title = title
  b.innerHTML =
    '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" ' +
    `stroke-linecap="round" stroke-linejoin="round">${ICON[icon]}</svg>`
  b.setAttribute('role', 'button')
  b.addEventListener('mousedown', (e) => {
    e.preventDefault()
    e.stopPropagation()
    run()
  })
  return b
}

export function tableView(node: Node, view: EditorView, _getPos: () => number | undefined, decorations: readonly Decoration[]): NodeView {
  const figure = document.createElement('figure')
  figure.className = 'md-table-fig table-figure'
  figure.setAttribute('cid', cid())
  figure.setAttribute('mdtype', 'table')
  const table = document.createElement('table')
  table.className = 'md-table'
  let bar: HTMLElement | null = null
  let focus: Focus | null = null
  const run = (cmd: Command) => {
    cmd(view.state, view.dispatch)
    view.focus()
  }

  const drawBar = () => {
    if (!focus) {
      bar?.remove()
      bar = null
      return
    }
    bar ??= document.createElement('div')
    bar.className = 'ty-table-edit md-table-edit md-tooltip-remove'
    bar.setAttribute('contenteditable', 'false')
    bar.textContent = ''
    const f = focus
    bar.appendChild(button('md-table-resize', t('renderer.table.resize'), 'resize', () => openResize(view, figure, f)))
    const gp = document.createElement('span')
    gp.className = 'md-align-gp'
    gp.dataset.col = String(f.col)
    for (const a of ['left', 'center', 'right'] as const) {
      const b = button(`md-align-${a}` + (f.aligns[f.col] === a ? ' active' : ''), t(ALIGN_LABEL[a]), a, () =>
        run(setAlign(a, f.col)),
      )
      gp.appendChild(b)
    }
    bar.appendChild(gp)
    bar.appendChild(button('md-table-more', t('renderer.table.more'), 'more', () => {
      const r = bar!.getBoundingClientRect()
      openMenu(view, r.right, r.bottom)
    }))
    bar.appendChild(button('md-table-delete', t('renderer.table.delete'), 'delete', () => run(deleteTable)))
    if (bar.parentNode !== figure) figure.insertBefore(bar, table)
  }

  const sync = (ds: readonly Decoration[]) => {
    const spec = ds.map((d) => (d as unknown as { spec: { tableFocus?: Focus; key?: string } }).spec).find((s) => s.tableFocus)
    const next = spec?.tableFocus ?? null
    if (JSON.stringify(next) === JSON.stringify(focus)) return
    focus = next
    drawBar()
  }
  figure.appendChild(table)
  figure.addEventListener('contextmenu', (e) => {
    if (!(e.target as HTMLElement).closest('td, th')) return
    e.preventDefault()
    const pos = view.posAtCoords({ left: e.clientX, top: e.clientY })
    if (pos) view.dispatch(view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(pos.pos))))
    openMenu(view, e.clientX, e.clientY)
  })
  sync(decorations)
  return {
    dom: figure,
    contentDOM: table,
    update(next, ds) {
      if (next.type !== node.type) return false
      node = next
      sync(ds)
      return true
    },
    stopEvent: (e) => !!bar && bar.contains(e.target as globalThis.Node),
    ignoreMutation: (m) => (m.type === 'selection' ? false : !table.contains(m.target)),
  }
}

// --- popups: size, context menu, insert dialog ----------------------------------------------------

/** One popup at a time, closed by Escape or a click outside. */
let popup: { el: HTMLElement; close: () => void } | null = null

function showPopup(el: HTMLElement, view: EditorView, onClose?: () => void) {
  popup?.close()
  const host = view.dom.closest('content') ?? document.body
  host.appendChild(el)
  const outside = (e: MouseEvent) => {
    if (!el.contains(e.target as globalThis.Node)) close()
  }
  const key = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault()
      close()
      view.focus()
    }
  }
  const close = () => {
    el.remove()
    document.removeEventListener('mousedown', outside, true)
    document.removeEventListener('keydown', key, true)
    if (popup?.el === el) popup = null
    onClose?.()
  }
  setTimeout(() => document.addEventListener('mousedown', outside, true))
  document.addEventListener('keydown', key, true)
  popup = { el, close }
  return close
}

function place(el: HTMLElement, x: number, y: number) {
  el.style.position = 'fixed'
  el.style.left = `${Math.max(4, Math.min(x, window.innerWidth - 240))}px`
  el.style.top = `${Math.max(4, Math.min(y, window.innerHeight - 40))}px`
}

function openResize(view: EditorView, figure: HTMLElement, f: Focus) {
  const el = document.createElement('div')
  el.className = 'md-table-resize-popover bw-popup'
  const grid = document.createElement('div')
  grid.className = 'md-table-resize-grid'
  const label = document.createElement('div')
  label.className = 'md-table-resize-label'
  const rowsIn = Object.assign(document.createElement('input'), { type: 'number', min: '1', value: String(f.rows) })
  const colsIn = Object.assign(document.createElement('input'), { type: 'number', min: '1', value: String(f.cols) })
  const apply = (r: number, c: number) => {
    close()
    view.focus()
    resizeTable(r, c)(view.state, view.dispatch)
  }
  const mark = (r: number, c: number) => {
    grid.querySelectorAll<HTMLElement>('span').forEach((s) => {
      s.classList.toggle('active', Number(s.dataset.r) <= r && Number(s.dataset.c) <= c)
    })
    label.textContent = `${r} × ${c}`
  }
  const R = Math.max(8, f.rows + 2)
  const C = Math.max(8, f.cols + 2)
  grid.style.gridTemplateColumns = `repeat(${C}, 14px)`
  for (let r = 1; r <= R; r++) {
    for (let c = 1; c <= C; c++) {
      const s = document.createElement('span')
      s.dataset.r = String(r)
      s.dataset.c = String(c)
      s.addEventListener('mouseenter', () => mark(r, c))
      s.addEventListener('mousedown', (e) => {
        e.preventDefault()
        apply(r, c)
      })
      grid.appendChild(s)
    }
  }
  const nums = document.createElement('div')
  nums.className = 'md-table-resize-numbers'
  const ok = document.createElement('button')
  ok.type = 'button'
  ok.textContent = t('renderer.table.apply')
  ok.addEventListener('click', () => apply(Number(rowsIn.value), Number(colsIn.value)))
  for (const i of [rowsIn, colsIn]) i.addEventListener('keydown', (e) => e.key === 'Enter' && (e.preventDefault(), ok.click()))
  nums.append(t('renderer.table.rows') + ' ', rowsIn, ' ' + t('renderer.table.columns') + ' ', colsIn, ok)
  el.append(grid, label, nums)
  mark(f.rows, f.cols)
  const r = figure.getBoundingClientRect()
  place(el, r.left, r.top + 28)
  const close = showPopup(el, view)
}

const MENU: [Key | null, Command | null][] = [
  ['renderer.table.insertRowAbove', addRow(false)],
  ['renderer.table.insertRowBelow', addRow(true)],
  ['renderer.table.insertColumnLeft', addCol(false)],
  ['renderer.table.insertColumnRight', addCol(true)],
  [null, null],
  ['renderer.table.moveRowUp', moveRow(-1)],
  ['renderer.table.moveRowDown', moveRow(1)],
  ['renderer.table.moveColumnLeft', moveCol(-1)],
  ['renderer.table.moveColumnRight', moveCol(1)],
  [null, null],
  ['renderer.table.deleteRow', deleteRow],
  ['renderer.table.deleteColumn', deleteCol],
  ['renderer.table.delete', deleteTable],
]

export function openMenu(view: EditorView, x: number, y: number) {
  const el = document.createElement('ul')
  el.className = 'dropdown-menu context-menu md-table-context-menu bw-popup'
  el.setAttribute('role', 'menu')
  for (const [label, cmd] of MENU) {
    const li = document.createElement('li')
    if (!cmd || !label) {
      li.className = 'divider'
      el.appendChild(li)
      continue
    }
    const a = document.createElement('a')
    a.textContent = t(label)
    a.setAttribute('role', 'menuitem')
    if (!cmd(view.state)) li.classList.add('disabled')
    li.addEventListener('mousedown', (e) => {
      e.preventDefault()
      close()
      cmd(view.state, view.dispatch)
      view.focus()
    })
    li.appendChild(a)
    el.appendChild(li)
  }
  place(el, x, y)
  const close = showPopup(el, view)
}

const dialogs = new WeakMap<EditorView, HTMLElement>()

function modalOpen(view: EditorView): boolean {
  return !!dialogs.get(view)?.isConnected
}

/**
 * Ctrl+T: dialog "Insert Table" (3 columns, 4 rows including the header). Enter or the
 * button confirms, Escape cancels.
 */
export const tableDialog: Command = (state, dispatch, view) => {
  if (tableAt(state) || !view) return false
  if (!dispatch) return true
  const el = document.createElement('div')
  el.id = 'table-insert-dialog'
  el.className = 'modal bw-popup bw-dialog'
  el.setAttribute('role', 'dialog')
  const title = document.createElement('h4')
  title.textContent = t('renderer.table.insertTitle')
  const cols = Object.assign(document.createElement('input'), { type: 'number', min: '1', value: '3', id: 'table-insert-cols' })
  const rows = Object.assign(document.createElement('input'), { type: 'number', min: '1', value: '4', id: 'table-insert-rows' })
  const field = (text: string, input: HTMLInputElement) => {
    const l = document.createElement('label')
    l.append(text, input)
    return l
  }
  const ok = document.createElement('button')
  ok.type = 'button'
  ok.className = 'btn btn-primary'
  ok.textContent = t('renderer.table.insert')
  const cancel = document.createElement('button')
  cancel.type = 'button'
  cancel.className = 'btn btn-default'
  cancel.textContent = t('renderer.table.cancel')
  const buttons = document.createElement('div')
  buttons.className = 'modal-footer'
  buttons.append(cancel, ok)
  el.append(title, field(t('renderer.table.columns') + ' ', cols), field(t('renderer.table.rows') + ' ', rows), buttons)
  el.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return
    e.preventDefault()
    ok.click()
  })
  ok.addEventListener('click', () => {
    close()
    view.focus()
    insertTable(Number(rows.value), Number(cols.value))(view.state, view.dispatch)
  })
  cancel.addEventListener('click', () => {
    close()
    view.focus()
  })
  el.style.position = 'fixed'
  el.style.left = '50%'
  el.style.top = '20%'
  el.style.transform = 'translateX(-50%)'
  const close = showPopup(el, view, () => dialogs.delete(view))
  dialogs.set(view, el)
  // after the caller has given the focus back to the editor
  setTimeout(() => {
    cols.focus()
    cols.select()
  })
  return true
}
