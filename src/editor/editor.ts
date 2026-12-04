import { EditorState, Selection, TextSelection } from 'prosemirror-state'
import { EditorView, type EditorProps } from 'prosemirror-view'
import { baseKeymap, chainCommands } from 'prosemirror-commands'
import { keymap } from 'prosemirror-keymap'
import { history, isHistoryTransaction, undo, redo } from 'prosemirror-history'
import type { Node } from 'prosemirror-model'
import { parse, type Session } from './parse'
import { serialize } from './serialize'
import { revealPlugin, type ImageResolver } from './decorations'
import { headingSync, insertLink, setHeading, shiftHeading, toggleInline, toggleUnderline } from './commands'
import { schema } from './schema'
import { blockInput, deleteTask, enterBlock, lineBreak, liftItem, moveBlock, nextCell, sinkItem, splitItem, taskGuard, toggleList, toggleQuote } from './blocks'
import { cellView } from './views'
import { searchPlugin } from './search'
import { codeKeys, codeView, enterFence, insertCodeBlock } from './nodes/code'
import { enterMath, finishMath, insertMathBlock, mathView } from './nodes/math'
import { enterMeta, insertMeta } from './nodes/meta'
import { defSync, liveRefs } from './nodes/footnote'
import { enterToc, insertToc, tocPlugin, tocView } from './nodes/toc'
import { enterAlert, quoteView, setAlert, ALERT_TYPES } from './nodes/alert'
import { enterHtml, htmlArrows, htmlBlockView, insertHtml } from './nodes/html'
import {
  addCol, addRow, deleteCol, deleteRow, deleteTable, moveCol, moveRow, setAlign, tableDialog, tablePlugin, tableView,
} from './nodes/table'
import { deleteBlock, insertParagraph, selectBlock } from './block-commands'
import { typingPlugin } from './typing'
import { htmlClosePlugin } from './html-close'
import { smartPlugin, whitespacePlugin } from './smart'
import { emojiPlugin } from './emoji'
import { lineCopyPlugin } from './line-copy'

export interface Editor {
  view: EditorView
  readonly session: Session
  /** current document as markdown */
  markdown(): string
  /** the document changed since load or the last markSaved() */
  dirty(): boolean
  markSaved(): void
  /** replace the whole document (open a file); keepSaved: still compare against the last saved state (source code mode) */
  load(source: string, keepSaved?: boolean): void
  /** fill the empty document with a source, byte for byte, as one undoable step (plain text pasted) */
  insertSource(source: string): void
  run(command: EditorCommand): boolean
  /** how image destinations become URLs (file location, typora-root-url) */
  setImageResolver(resolve: ImageResolver): void
  /** parse the current text anew (changed settings); bytes, changed state and cursor stay */
  refresh(): void
}

export type EditorCommand =
  | 'undo' | 'redo' | 'strong' | 'em' | `heading:${0 | 1 | 2 | 3 | 4 | 5 | 6}`
  | 'meta' | 'toc' | 'htmlBlock' | 'table' | `alert:${(typeof ALERT_TYPES)[number] | 'none'}`
  | 'deleteBlock' | 'selectBlock' | 'paragraphBefore' | 'paragraphAfter'
  | 'table:rowAbove' | 'table:rowBelow' | 'table:colLeft' | 'table:colRight' | 'table:deleteRow' | 'table:deleteCol'
  | 'table:rowUp' | 'table:rowDown' | 'table:colLeftMove' | 'table:colRightMove' | 'table:delete'
  | 'table:alignLeft' | 'table:alignCenter' | 'table:alignRight'

export interface EditorOptions {
  onChange?: (dirty: boolean) => void
}

export function createEditor(mount: HTMLElement, source: string, opts: EditorOptions = {}): Editor {
  let session: Session
  let savedDoc: Node
  let lastDirty = false
  let resolveImage: ImageResolver | undefined
  /** sessions around insertSource (undo goes back before it) */
  let pasted: { emptyDoc: Node; before: Session; after: Session } | null = null

  const commands = () => ({
    undo,
    redo,
    strong: toggleInline('strong', session),
    em: toggleInline('em', session),
    ...Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((n) => [`heading:${n}`, setHeading(n, session.style)])),
    // blocks
    meta: insertMeta,
    toc: insertToc,
    htmlBlock: insertHtml,
    table: tableDialog,
    ...Object.fromEntries(ALERT_TYPES.map((t) => [`alert:${t}`, setAlert(t)])),
    'alert:none': setAlert(null),
    deleteBlock,
    selectBlock,
    paragraphBefore: insertParagraph(false),
    paragraphAfter: insertParagraph(true),
    'table:rowAbove': addRow(false),
    'table:rowBelow': addRow(true),
    'table:colLeft': addCol(false),
    'table:colRight': addCol(true),
    'table:deleteRow': deleteRow,
    'table:deleteCol': deleteCol,
    'table:rowUp': moveRow(-1),
    'table:rowDown': moveRow(1),
    'table:colLeftMove': moveCol(-1),
    'table:colRightMove': moveCol(1),
    'table:delete': deleteTable,
    'table:alignLeft': setAlign('left'),
    'table:alignCenter': setAlign('center'),
    'table:alignRight': setAlign('right'),
  })

  const makeState = (src: string) => {
    const parsed = parse(src)
    session = parsed.session
    savedDoc = parsed.doc
    const c = commands()
    const keys: Record<string, (typeof c)['undo']> = {
      'Mod-z': undo,
      'Mod-Shift-z': redo,
      'Mod-y': redo,
      'Mod-b': c.strong,
      'Mod-i': c.em,
      'Mod-Shift-`': toggleInline('code', session),
      'Alt-Shift-5': toggleInline('strike', session),
      'Mod-u': toggleUnderline,
      'Mod-k': insertLink,
      Enter: chainCommands(enterFence, enterMath, enterMeta, enterToc, enterHtml, enterAlert, enterBlock, splitItem),
      'Shift-Enter': lineBreak,
      Tab: chainCommands(nextCell, sinkItem),
      'Shift-Tab': (s, d) => liftItem(s, d),
      'Mod-Shift-]': toggleList(schema.nodes.bullet_list, session.style),
      'Mod-Shift-[': toggleList(schema.nodes.ordered_list, session.style),
      'Mod-Shift-q': toggleQuote,
      'Mod-=': shiftHeading(-1),
      'Mod--': shiftHeading(1),
      'Alt-ArrowUp': moveBlock(-1),
      'Alt-ArrowDown': moveBlock(1),
      Backspace: deleteTask,
      'Mod-Shift-k': insertCodeBlock(() => session.style.fence),
      'Mod-Shift-m': insertMathBlock,
      // ends a math block; in a table a new row below
      'Mod-Enter': chainCommands(finishMath, addRow(true)),
    }
    for (let n = 0; n <= 6; n++) keys[`Mod-${n}`] = c[`heading:${n}` as keyof typeof c]
    keys['Mod-t'] = tableDialog
    // table keys win over the general block keys
    const tableKeys = keymap({
      'Mod-Shift-Backspace': deleteRow,
      'Alt-ArrowUp': moveRow(-1),
      'Alt-ArrowDown': moveRow(1),
      'Alt-ArrowLeft': moveCol(-1),
      'Alt-ArrowRight': moveCol(1),
    })
    return EditorState.create({
      doc: parsed.doc,
      plugins: [
        lineCopyPlugin, emojiPlugin, tablePlugin, history(), htmlClosePlugin, typingPlugin, blockInput, htmlArrows, keymap(codeKeys), tableKeys, keymap(keys), keymap(baseKeymap), headingSync, defSync, taskGuard, tocPlugin,
        searchPlugin(), smartPlugin, whitespacePlugin, revealPlugin((st) => liveRefs(st.doc, session.refs), () => resolveImage),
      ],
    })
  }

  const notify = () => {
    const d = !view.state.doc.eq(savedDoc)
    if (d !== lastDirty) {
      lastDirty = d
      opts.onChange?.(d)
    }
  }

  // fresh functions on every call: handing them to setProps makes the view build every block anew
  const nodeViews = (): EditorProps['nodeViews'] => ({
    table_cell: cellView.bind(null),
    table_header: cellView.bind(null),
    table: tableView.bind(null),
    toc: tocView.bind(null),
    blockquote: quoteView.bind(null),
    html_block: htmlBlockView(() => resolveImage),
    code_block: codeView.bind(null),
    math_block: mathView.bind(null),
  })

  const view = new EditorView(
    { mount },
    {
      state: makeState(source),
      attributes: { role: 'textbox', spellcheck: 'false' },
      nodeViews: nodeViews(),
      dispatchTransaction(tr) {
        view.updateState(view.state.apply(tr))
        if (pasted && isHistoryTransaction(tr)) Object.assign(session, view.state.doc.eq(pasted.emptyDoc) ? pasted.before : pasted.after)
        if (tr.docChanged) notify()
      },
    },
  )

  return {
    view,
    get session() {
      return session
    },
    markdown: () => serialize(view.state.doc, session),
    dirty: () => !view.state.doc.eq(savedDoc),
    markSaved() {
      // the session keeps the loaded originals: saving again yields the same bytes, undo history stays
      savedDoc = view.state.doc
      lastDirty = false
      opts.onChange?.(false)
    },
    load(src: string, keepSaved = false) {
      pasted = null
      const saved = savedDoc
      view.updateState(makeState(src))
      if (keepSaved) {
        savedDoc = saved
        return notify()
      }
      lastDirty = false
      opts.onChange?.(false)
    },
    insertSource(src: string) {
      const parsed = parse(src)
      // the commands hold the session object: take over the new originals in place; undo and redo
      // across this step switch between the old and the new session
      pasted = { emptyDoc: view.state.doc, before: { ...session }, after: parsed.session }
      Object.assign(session, parsed.session)
      const tr = view.state.tr.replaceWith(0, view.state.doc.content.size, parsed.doc.content)
      view.dispatch(tr.setSelection(Selection.atEnd(tr.doc)).scrollIntoView())
    },
    refresh() {
      const { anchor, head } = view.state.selection
      const focused = view.hasFocus()
      // scroll positions survive the rebuild of the blocks
      const scrolled: [Element, number][] = []
      for (let el = mount.parentElement; el; el = el.parentElement) if (el.scrollTop) scrolled.push([el, el.scrollTop])
      this.load(this.markdown(), true)
      // node views of unchanged blocks would be kept: build all of them with the new settings
      view.setProps({ nodeViews: nodeViews() })
      for (const [el, top] of scrolled) el.scrollTop = top
      const max = view.state.doc.content.size
      try {
        const doc = view.state.doc
        const sel = TextSelection.between(doc.resolve(Math.min(anchor, max)), doc.resolve(Math.min(head, max)))
        view.dispatch(view.state.tr.setSelection(sel).setMeta('addToHistory', false))
      } catch {
        // structure changed under the cursor: keep the start
      }
      if (focused) view.focus()
    },
    setImageResolver(resolve) {
      resolveImage = resolve
      view.dispatch(view.state.tr)
    },
    run(command) {
      const c = commands() as Record<string, (s: EditorState, d?: EditorView['dispatch']) => boolean>
      const fn = c[command]
      if (!fn) return false
      return fn(view.state, view.dispatch)
    },
  }
}

/** Put the cursor at offset `delta` after the first occurrence of `needle` in a textblock. */
export function cursorAt(view: EditorView, needle: string, delta = 0) {
  let target = -1
  view.state.doc.descendants((n, pos) => {
    if (target >= 0) return false
    if (n.isTextblock) {
      const k = n.textContent.indexOf(needle)
      if (k >= 0) target = pos + 1 + k + delta
      return false
    }
    return true
  })
  if (target < 0) throw new Error('not found: ' + needle)
  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, target)))
}
