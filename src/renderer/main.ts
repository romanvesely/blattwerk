import { createEditor, type Editor, type EditorCommand } from '../editor/editor'
import type { BlattwerkApi, ThemeSheets } from '../preload/preload'
import { makeImageResolver } from './image-path'
import { initSidebar } from './sidebar'
import { initSearchPanel } from './search/panel'
import 'codemirror/lib/codemirror.css'
import './code.css'
import './diagram.css'
import './export-render'
import '../editor/nodes/blocks.css'
import '../editor/emoji.css'
import { initModes } from './modes'
import { initLinks } from './links'
import { applyPrefs } from '../editor/nodes/options'
import { initImages } from './images'
import { initDocument } from './document'
import { initTitleBar } from './titlebar'

declare global {
  interface Window {
    blattwerk: BlattwerkApi
    /** for scripted checks (screenshots, e2e) */
    editor?: Editor
  }
}

const api = window.blattwerk
initTitleBar(api)
// editor and Markdown preferences: before the first parse, and live (the document is parsed anew)
applyPrefs(api.prefs.current())
const write = document.getElementById('write')!
const editor = createEditor(write, '', { onChange: (dirty) => api.setDirty(dirty) })
window.editor = editor
api.prefs.onChange((p) => {
  if (applyPrefs(p)) editor.refresh()
})
const sidebar = initSidebar(editor, api)
const searchPanel = initSearchPanel(editor)
const modes = initModes(editor, api, sidebar)
initLinks(editor, api, sidebar)
const images = initImages(editor, api, { save })
;(window as unknown as { images: unknown }).images = images
const documentUi = initDocument(editor, api, { save: () => save(false) })
document.addEventListener('keydown', (e) => searchPanel.handleKey(e), true)
;(window as unknown as { searchPanel: unknown }).searchPanel = searchPanel

// Loading order: base (#bg_css) -> theme -> base.user.css -> {theme}.user.css.
// The build moves the base sheet to the end of <head>, so the placeholders follow it again.
const PLACEHOLDERS = ['theme_css', 'base_user_css', 'theme_user_css']
const baseLink = document.querySelector<HTMLLinkElement>('link[rel=stylesheet]:not([id])')
if (baseLink) baseLink.id = 'bg_css'
for (const id of PLACEHOLDERS) {
  const link = document.getElementById(id) as HTMLLinkElement
  link.crossOrigin = 'anonymous' // theme rules stay readable for the editor (e.g. @import checks)
  document.head.appendChild(link)
}

let themeLoaded: Promise<void> = Promise.resolve()

/** Fills the placeholders after the base sheet; html[data-theme] is set once all have loaded. */
function applyTheme(t: ThemeSheets) {
  const sheets: [string, string | null][] = [
    ['theme_css', t.theme],
    ['base_user_css', t.baseUser],
    ['theme_user_css', t.themeUser],
  ]
  delete document.documentElement.dataset.theme
  themeLoaded = Promise.all(
    sheets.map(([id, href]) => {
      const link = document.getElementById(id) as HTMLLinkElement
      if (!href) {
        link.removeAttribute('href')
        return Promise.resolve()
      }
      if (link.getAttribute('href') === href) {
        // same URL again (reload): fetch it anew
        href += (href.includes('?') ? '&' : '?') + 't=' + Date.now()
      }
      return new Promise<void>((done) => {
        link.onload = link.onerror = () => done()
        link.href = href!
      })
    }),
  ).then(() => {
    document.documentElement.dataset.theme = t.name ?? ''
  })
}

async function save(saveAs: boolean) {
  modes.beforeSave()
  const path = await api.save(editor.markdown(), saveAs)
  if (path) {
    editor.markSaved()
    editor.setImageResolver(makeImageResolver(path, editor.markdown()))
  }
  return path
}

api.onTheme(applyTheme)

api.onOpen(async (doc) => {
  editor.load(doc.content)
  searchPanel.refresh()
  editor.setImageResolver(makeImageResolver(doc.path, doc.content))
  editor.view.focus()
  await themeLoaded
  await document.fonts.ready
  requestAnimationFrame(() => api.shotReady())
})

api.onCommand(async (cmd) => {
  if (sidebar.handleCommand(cmd)) return
  if (modes.handleCommand(cmd)) return
  if (images.handleCommand(cmd)) return
  if (documentUi.handleCommand(cmd)) return
  if (cmd === 'save' || cmd === 'saveAs') {
    const path = await save(cmd === 'saveAs')
    if (path) documentUi.saved(path)
  }
  else if (cmd === 'saveAndClose') {
    if (await save(false)) api.close()
  } else editor.run(cmd as EditorCommand)
  editor.view.focus()
})
