// Clipboard in the editor window:
// - Ctrl+C / Ctrl+X: HTML (with the theme's look inlined) and the Markdown source as plain text;
//   with "Ctrl+C copies only the Markdown source" only the plain text.
// - Copy as Markdown / HTML code / HTML without theme styles / plain text (menu, via main).
// - Ctrl+V: HTML from elsewhere becomes Markdown (Smart Paste); plain text is Markdown source.
// - Ctrl+Shift+V: plain text as it is (HTML only on the clipboard: its source as text).

import type { EditorView } from 'prosemirror-view'
import type { Editor } from '../../editor/editor'
import type { BlattwerkApi } from '../../preload/preload'
import { OWN_MARK, htmlToMarkdown, insertMarkdown, isEmptyDoc, markdownToHtml, markdownToText, selectionMarkdown, stripControl } from './convert'

const STYLE_PROPS = ['color', 'background-color', 'font-family', 'font-size', 'font-weight', 'font-style', 'text-decoration-line'] as const
const STYLED_TAGS = ['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'a', 'strong', 'em', 'code', 'pre', 'blockquote', 'table', 'th', 'td', 'li', 'del', 'hr']

/** HTML with the current theme's colours and fonts inlined, taken from elements on screen. */
function themed(html: string): string {
  const write = document.getElementById('write')!
  const box = document.createElement('div')
  box.innerHTML = html
  const css = (el: Element, keep: readonly string[]) => {
    const cs = getComputedStyle(el)
    return keep.map((p) => `${p}:${cs.getPropertyValue(p)}`).join(';')
  }
  for (const tag of STYLED_TAGS) {
    const sample = write.querySelector(tag === 'pre' ? 'pre.md-fences' : tag)
    if (!sample) continue
    const style = css(sample, STYLE_PROPS)
    for (const el of box.querySelectorAll(tag)) (el as HTMLElement).setAttribute('style', style)
  }
  return `<div ${OWN_MARK}="" style="${css(write, ['color', 'font-family', 'font-size', 'line-height'])}">${box.innerHTML}</div>`
}

const plainHtml = (html: string) => `<div ${OWN_MARK}="">${html}</div>`

export interface Clipboard {
  handleCommand(cmd: string): boolean
}

export function initClipboard(editor: Editor, api: BlattwerkApi): Clipboard {
  const view = editor.view
  const markdownOfSelection = () => selectionMarkdown(view.state, editor.session)

  /** Inserts Markdown at the cursor; an empty document takes plain text byte for byte. */
  function paste(markdown: string, asText: boolean) {
    if (!markdown) return
    if (asText && isEmptyDoc(view.state.doc)) {
      editor.insertSource(stripControl(markdown))
      return
    }
    view.dispatch(insertMarkdown(view.state, markdown, editor.session))
  }

  function onCopy(v: EditorView, e: Event, cut: boolean): boolean {
    const ev = e as ClipboardEvent
    if (v.state.selection.empty || !ev.clipboardData) return false
    const markdown = markdownOfSelection()
    ev.clipboardData.clearData()
    ev.clipboardData.setData('text/plain', markdown)
    if (!api.prefs.current().editor.copyPlainSource) ev.clipboardData.setData('text/html', themed(markdownToHtml(markdown)))
    ev.preventDefault()
    if (cut && v.editable) v.dispatch(v.state.tr.deleteSelection().scrollIntoView())
    return true
  }

  view.setProps({
    handleDOMEvents: {
      copy: (v, e) => onCopy(v, e, false),
      cut: (v, e) => onCopy(v, e, true),
    },
    handlePaste(v, e) {
      const data = e.clipboardData
      if (!data || !v.editable) return false
      const html = data.getData('text/html')
      const text = data.getData('text/plain')
      if (v.state.selection.$from.parent.type.spec.code) {
        v.dispatch(v.state.tr.insertText(stripControl(text)))
        return true
      }
      if (html && !html.includes(OWN_MARK)) {
        const markdown = htmlToMarkdown(html)
        if (markdown) {
          paste(markdown, false)
          return true
        }
      }
      if (!text) return false
      paste(text, true)
      return true
    },
  })

  api.doc.onPastePlain((text) => {
    if (view.editable) paste(text, true)
    view.focus()
  })

  const copyAs: Record<string, () => { text?: string; html?: string }> = {
    'doc:copy:markdown': () => ({ text: markdownOfSelection() }),
    'doc:copy:htmlCode': () => ({ text: markdownToHtml(markdownOfSelection()) }),
    'doc:copy:plainHtml': () => {
      const m = markdownOfSelection()
      return { text: m, html: plainHtml(markdownToHtml(m)) }
    },
    'doc:copy:text': () => ({ text: markdownToText(markdownOfSelection()) }),
  }

  return {
    handleCommand(cmd) {
      const f = copyAs[cmd]
      if (!f) return false
      if (!view.state.selection.empty) void api.doc.writeClipboard(f())
      return true
    },
  }
}
