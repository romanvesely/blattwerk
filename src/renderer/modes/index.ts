// View modes in the editor window: source code mode, focus and typewriter mode (shared by all
// windows through the main process), read-only mode, zoom hint and Ctrl+wheel, status bar, toolbar,
// font size, and the notice bar shown when a mode is switched on.

import type { Editor } from '../../editor/editor'
import type { BlattwerkApi } from '../../preload/preload'
import type { Prefs } from '../../prefs/schema'
import { initSourceMode } from './source'
import { initToolbar } from './toolbar'
import { initFooter } from '../statusbar/footer'
import { t } from '../../i18n'
import { modKey } from '../../platform'
import { scroller, scrollerTop } from '../scroll'
import './modes.css'

export interface Modes {
  handleCommand(cmd: string): boolean
  /** before saving: source edits into the editor */
  beforeSave(): void
}

const NOTICES = {
  focus: { title: 'renderer.modes.focusTitle', text: 'renderer.modes.focusText' },
  typewriter: { title: 'renderer.modes.typewriterTitle', text: 'renderer.modes.typewriterText' },
} as const

export function initModes(editor: Editor, api: BlattwerkApi, sidebar: { handleCommand(cmd: string): boolean }): Modes {
  const body = document.body
  const write = document.getElementById('write')!
  if (navigator.userAgent.includes('Linux')) body.classList.add('os-linux')
  let prefs: Prefs = api.prefs.current()
  let modes = { focus: false, typewriter: false }
  let readOnly = false

  const source = initSourceMode(editor, {
    onToggle(on) {
      footer.setModes({ source: on, ...modes })
      footer.update()
    },
    onCursor() {
      footer.update()
      if (modes.typewriter) source.center()
    },
  })
  source.cm.on('changes', () => footer.update())

  const footer = initFooter(editor, {
    sidebar: () => sidebar.handleCommand('toggle'),
    source: () => source.toggle(),
    focus: () => api.modes.set({ focus: !modes.focus }),
    typewriter: () => api.modes.set({ typewriter: !modes.typewriter }),
  })
  const toolbar = initToolbar(editor)

  // notice bar
  const box = document.createElement('div')
  box.className = 'md-notification-container'
  box.innerHTML = `<div id="md-notification" role="status"><div class="bw-notice-text"><strong></strong><span></span></div>
    <label class="bw-notice-hide"><input type="checkbox"> ${t('renderer.modes.dontShowAgain')}</label><button class="btn btn-default" type="button">${t('renderer.modes.close')}</button></div>`
  box.hidden = true
  body.insertBefore(box, body.firstChild)
  let noticeId = ''
  const closeNotice = () => {
    const hide = (box.querySelector('input') as HTMLInputElement).checked
    if (hide && noticeId) api.prefs.hideNotice(noticeId)
    box.hidden = true
    body.classList.remove('ty-show-notification')
  }
  box.querySelector('button')!.addEventListener('click', closeNotice)
  function notice(id: keyof typeof NOTICES) {
    if (prefs.hiddenNotices.includes(id) || !document.hasFocus()) return
    noticeId = id
    box.querySelector('strong')!.textContent = t(NOTICES[id].title)
    box.querySelector('span')!.textContent = ' ' + t(NOTICES[id].text)
    ;(box.querySelector('input') as HTMLInputElement).checked = false
    box.hidden = false
    body.classList.add('ty-show-notification')
  }

  // typewriter: keep the cursor line in the middle of the window
  function center() {
    if (!modes.typewriter) return
    if (source.on) return source.center()
    try {
      const c = editor.view.coordsAtPos(editor.view.state.selection.head)
      const box = scroller()
      box.scrollBy(0, (c.top + c.bottom) / 2 - scrollerTop() - box.clientHeight / 2)
    } catch {
      // no coordinates (hidden): nothing to do
    }
  }
  let typed = false
  write.addEventListener('input', () => {
    typed = true
    requestAnimationFrame(center)
  })
  write.addEventListener('keydown', (e) => {
    if (e.key.startsWith('Arrow') || e.key.startsWith('Page') || e.key === 'Home' || e.key === 'End' || e.key === 'Enter') typed = true
  })
  document.addEventListener('selectionchange', () => {
    footer.update()
    if (modes.typewriter && (prefs.editor.typewriterAlways || typed)) requestAnimationFrame(center)
    typed = false
  })
  new MutationObserver(() => footer.update()).observe(write, { childList: true, subtree: true, characterData: true })

  api.modes.onState((s) => {
    const was = modes
    modes = s
    body.classList.toggle('on-focus-mode', s.focus)
    body.classList.toggle('ty-on-typewriter-mode', s.typewriter)
    footer.setModes({ source: source.on, ...s })
    if (s.focus && !was.focus) notice('focus')
    else if (s.typewriter && !was.typewriter) notice('typewriter')
    if (s.typewriter) requestAnimationFrame(center)
  })

  // zoom: hint at the top right, Ctrl+wheel (macOS: Command+wheel or a pinch) only when allowed
  const hint = document.createElement('div')
  hint.id = 'zoom-hint'
  hint.hidden = true
  body.appendChild(hint)
  let hintTimer = 0
  api.modes.onZoomed((f) => {
    hint.textContent = t('renderer.modes.zoom', { n: Math.round(f * 100) })
    hint.hidden = false
    clearTimeout(hintTimer)
    hintTimer = window.setTimeout(() => (hint.hidden = true), 1200)
  })
  let wheelAt = 0
  window.addEventListener(
    'wheel',
    (e) => {
      // a pinch on a touchpad arrives with ctrlKey
      if (!e.ctrlKey && !modKey(e)) return
      e.preventDefault() // never the browser's own zoom: ours is stored and shared
      if (!prefs.appearance.wheelZoom || e.timeStamp - wheelAt < 80 || !e.deltaY) return
      wheelAt = e.timeStamp
      api.modes.zoom(e.deltaY < 0 ? 'in' : 'out')
    },
    { passive: false },
  )

  // read-only: links open with a single click (renderer/links.ts reads body.bw-read-only)
  async function toggleReadOnly() {
    if (!readOnly && editor.dirty()) {
      const r = await api.modes.askSaveForReadOnly()
      if (r === 2) return
      if (r === 0) {
        const path = await api.save(editor.markdown(), false)
        if (!path) return
        editor.markSaved()
      }
    }
    if (source.on) source.toggle()
    readOnly = !readOnly
    editor.view.setProps({ editable: () => !readOnly })
    body.classList.toggle('bw-read-only', readOnly)
    api.modes.setReadOnly(readOnly)
  }

  function applyPrefs(p: Prefs) {
    prefs = p
    body.classList.toggle('show-footer', p.appearance.statusBar)
    body.classList.toggle('ty-show-word-count', p.appearance.alwaysShowWordCount)
    footer.applyPrefs(p)
    toolbar.show(p.appearance.toolbar)
    document.documentElement.style.fontSize = p.appearance.fontSize > 0 ? `${p.appearance.fontSize}px` : ''
  }
  applyPrefs(prefs)
  api.prefs.onChange(applyPrefs)
  footer.update()

  return {
    handleCommand(cmd) {
      if (cmd === 'mode:source') {
        if (!readOnly) source.toggle()
        return true
      }
      if (cmd === 'mode:readonly') {
        toggleReadOnly()
        return true
      }
      return false
    },
    beforeSave: () => source.flush(),
  }
}
