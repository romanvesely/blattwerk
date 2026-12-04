// Documents in the editor window: autosave, drafts, save confirmation,
// rename prompt, restored drafts and duplicates as unsaved changes.

import type { Editor } from '../../editor/editor'
import type { BlattwerkApi } from '../../preload/preload'
import { initClipboard } from '../clipboard'
import { initSpell } from '../spell'
import { t } from '../../i18n'
import './document.css'

export interface DocumentUi {
  handleCommand(cmd: string): boolean
  /** after an explicit save: short confirmation */
  saved(path: string): void
}

const DRAFT_DELAY = 400

export function initDocument(editor: Editor, api: BlattwerkApi, opts: { save(): Promise<string | null> }): DocumentUi {
  const clip = initClipboard(editor, api)
  initSpell(editor, api)

  // ---- notice (save confirmation) ----
  const toast = document.createElement('div')
  toast.className = 'bw-toast'
  toast.setAttribute('role', 'status')
  toast.hidden = true
  document.body.appendChild(toast)
  let toastTimer = 0
  function notify(text: string) {
    toast.textContent = text
    toast.hidden = false
    clearTimeout(toastTimer)
    toastTimer = window.setTimeout(() => (toast.hidden = true), 1600)
  }

  // ---- drafts: written shortly after each change while there are unsaved changes ----
  let draftTimer = 0
  let hadDraft = false
  function pushDraft() {
    draftTimer = 0
    const dirty = editor.dirty()
    if (dirty) {
      api.doc.draft(editor.markdown())
      hadDraft = true
    } else if (hadDraft) {
      api.doc.draft(null)
      hadDraft = false
    }
  }
  const prevDispatch = editor.view.props.dispatchTransaction!
  editor.view.setProps({
    dispatchTransaction(tr) {
      prevDispatch.call(editor.view, tr)
      if (tr.docChanged && !draftTimer) draftTimer = window.setTimeout(pushDraft, DRAFT_DELAY)
    },
  })
  window.addEventListener('beforeunload', () => {
    if (draftTimer) pushDraft()
  })

  // ---- autosave: every autoSaveTimer minutes, documents with a file only ----
  let autoTimer = 0
  let minutes = 3
  const restartAutosave = () => {
    clearInterval(autoTimer)
    autoTimer = 0
    if (!api.prefs.current().general.autoSave) return
    autoTimer = window.setInterval(() => {
      if (editor.dirty()) api.doc.autosaveTick()
    }, minutes * 60_000)
  }
  api.doc.init().then((c) => {
    minutes = c.autoSaveMinutes
    restartAutosave()
  })
  let autoSave = api.prefs.current().general.autoSave
  api.prefs.onChange((p) => {
    if (p.general.autoSave !== autoSave) {
      autoSave = p.general.autoSave
      restartAutosave()
    }
  })

  // ---- content from the main process ----
  api.doc.onLoadDirty((content) => {
    editor.load('')
    editor.load(content, true)
    editor.view.focus()
    pushDraft()
  })
  api.doc.onSwitchedTo(() => {
    editor.markSaved()
    notify(t('renderer.doc.copyOpened'))
  })
  api.doc.onMoved(({ assets }) => {
    // the image folder moved along: links into it follow
    if (assets) {
      const [from, to] = assets
      const md = editor.markdown()
      const next = md.split(`](${from}/`).join(`](${to}/`).split(`](./${from}/`).join(`](./${to}/`).split(`src="${from}/`).join(`src="${to}/`)
      if (next !== md) editor.load(next, true)
    }
  })

  // ---- rename prompt ----
  function renamePrompt() {
    const current = document.title.replace(/^• /, '').replace(/ – blattwerk$/, '')
    const box = document.createElement('div')
    box.className = 'modal bw-doc-modal in'
    box.innerHTML = `<form class="modal-dialog" role="dialog" aria-label="${t('renderer.doc.rename')}">
      <label>${t('renderer.doc.newName')} <input type="text" name="name" spellcheck="false"></label>
      <p class="bw-doc-error" hidden></p>
      <div class="bw-doc-buttons"><button type="button" class="btn btn-default" data-x>${t('renderer.doc.cancel')}</button><button type="submit" class="btn btn-primary">${t('renderer.doc.rename')}</button></div>
    </form>`
    document.body.appendChild(box)
    const input = box.querySelector('input')!
    const err = box.querySelector('.bw-doc-error') as HTMLElement
    input.value = current
    input.focus()
    input.setSelectionRange(0, current.lastIndexOf('.') > 0 ? current.lastIndexOf('.') : current.length)
    const close = () => {
      box.remove()
      editor.view.focus()
    }
    box.querySelector('[data-x]')!.addEventListener('click', close)
    box.addEventListener('keydown', (e) => e.key === 'Escape' && close())
    box.querySelector('form')!.addEventListener('submit', async (e) => {
      e.preventDefault()
      const r = await api.doc.rename(input.value.trim())
      if (r.ok) close()
      else {
        err.textContent = r.error ?? t('renderer.doc.renameFailed')
        err.hidden = false
      }
    })
  }

  return {
    handleCommand(cmd) {
      if (clip.handleCommand(cmd)) return true
      if (cmd === 'doc:autosave') {
        if (editor.dirty()) void opts.save()
        return true
      }
      if (cmd === 'doc:rename') {
        renamePrompt()
        return true
      }
      return false
    },
    saved() {
      if (draftTimer) clearTimeout(draftTimer)
      draftTimer = 0
      hadDraft = false
      notify(t('renderer.doc.saved'))
    },
  }
}
