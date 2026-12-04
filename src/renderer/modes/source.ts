// Source code mode (Ctrl+/): one CodeMirror 5 instance over the whole document in div#typora-source,
// body.typora-sourceview-on while it shows. Edits flow back into the editor (debounced and before
// saving) by reloading the Markdown; unchanged blocks keep their bytes because the reload reads
// them from the same text. Cursor and scroll position travel through the blocks' source lines.

import CodeMirror from 'codemirror'
import 'codemirror/mode/markdown/markdown'
import 'codemirror/mode/xml/xml'
import 'codemirror/addon/selection/active-line'
import 'codemirror/lib/codemirror.css'
import { TextSelection } from 'prosemirror-state'
import type { Editor } from '../../editor/editor'
import { parse } from '../../editor/parse'
import { fromSource, toSourceOffset } from './source-map'
import { scroller, scrollerTop } from '../scroll'

export interface SourceMode {
  readonly on: boolean
  toggle(): void
  /** write pending source edits into the editor */
  flush(): void
  /** keep the cursor line in the middle (typewriter mode) */
  center(): void
  cm: CodeMirror.Editor
}

export function initSourceMode(editor: Editor, opts: { onToggle(on: boolean): void; onCursor(): void }): SourceMode {
  const host = document.createElement('div')
  host.id = 'typora-source'
  document.body.insertBefore(host, document.querySelector('content')?.nextSibling ?? null)
  const cm = CodeMirror(host, {
    mode: { name: 'markdown', highlightFormatting: true, xml: true },
    theme: 'typora-default',
    lineWrapping: true,
    lineNumbers: true,
    // like the reference: a number on the first line and every tenth
    lineNumberFormatter: (n: number) => (n === 1 || n % 10 === 0 ? String(n) : ''),
    styleActiveLine: true,
    indentUnit: 4,
    tabSize: 4,
    spellcheck: false,
    inputStyle: 'contenteditable',
    extraKeys: { Tab: (c: CodeMirror.Editor) => c.replaceSelection('\t') },
  } as CodeMirror.EditorConfiguration)

  let on = false
  let synced = '' // the text the editor holds
  let syncedDoc: unknown = null // the editor doc after our last write; another doc means a file was opened meanwhile
  let timer: number | null = null

  function flush() {
    if (timer !== null) {
      clearTimeout(timer)
      timer = null
    }
    if (!on) return
    if (editor.view.state.doc !== syncedDoc) {
      // another file was loaded while the source showed: show that one, drop nothing into it
      synced = editor.markdown()
      cm.setValue(synced)
      cm.clearHistory()
      syncedDoc = editor.view.state.doc
      return
    }
    const text = cm.getValue()
    if (text === synced) return
    synced = text
    editor.load(text, true)
    syncedDoc = editor.view.state.doc
  }

  cm.on('changes', () => {
    if (timer !== null) clearTimeout(timer)
    timer = window.setTimeout(flush, 400)
  })
  cm.on('cursorActivity', () => opts.onCursor())

  const topY = () => Math.max((document.querySelector('header') as HTMLElement | null)?.offsetHeight ?? 0, scrollerTop())

  function enter() {
    const view = editor.view
    const md = editor.markdown()
    const doc = view.state.doc
    const cursor = toSourceOffset(doc, view.state.selection.head, md)
    // first block at the top of the window keeps its place
    const rect = view.dom.getBoundingClientRect()
    const probe = view.posAtCoords({ left: rect.left + rect.width / 2, top: Math.max(rect.top, topY()) + 8 })
    const topOff = probe ? toSourceOffset(doc, probe.pos, md) : 0
    synced = md
    syncedDoc = doc
    on = true
    cm.setValue(md)
    cm.clearHistory()
    document.body.classList.add('typora-sourceview-on')
    cm.refresh()
    const top = cm.posFromIndex(topOff)
    // 'local' heights include the top padding of the lines
    const pad = parseFloat(getComputedStyle(cm.getWrapperElement().querySelector('.CodeMirror-lines')!).paddingTop) || 0
    cm.scrollTo(null, Math.max(0, cm.heightAtLine(top.line, 'local') - pad))
    cm.setCursor(cm.posFromIndex(cursor), undefined, { scroll: false })
    cm.focus()
    opts.onToggle(true)
  }

  function leave() {
    flush()
    on = false
    const text = cm.getValue()
    const { line, ch } = cm.getCursor()
    const topLine = cm.lineAtHeight(cm.getScrollInfo().top + 4, 'local')
    // the editor's doc has the structure of a fresh parse of the text (round trip)
    const parsed = parse(text)
    const pos = fromSource(parsed.doc, parsed.session, line, ch)
    const topPos = fromSource(parsed.doc, parsed.session, topLine, 0)
    document.body.classList.remove('typora-sourceview-on')
    const view = editor.view
    const size = view.state.doc.content.size
    view.dispatch(view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(Math.min(pos, size)))))
    view.focus()
    try {
      const c = view.coordsAtPos(Math.min(topPos, size))
      scroller().scrollBy(0, c.top - topY() - 8)
    } catch {
      // position without coordinates: leave the scroll position
    }
    opts.onToggle(false)
  }

  return {
    get on() {
      return on
    },
    toggle: () => (on ? leave() : enter()),
    flush,
    center() {
      if (!on) return
      const c = cm.cursorCoords(null, 'local')
      cm.scrollTo(null, c.top - cm.getScrollInfo().clientHeight / 2)
    },
    cm,
  }
}
