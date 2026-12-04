// Preferences window: dialog listing the kept drafts. "Open" shows the draft in a new
// window as unsaved changes and takes it out of the folder; "Delete" removes it.

import type { BlattwerkApi } from '../../preload/preload'
import type { DraftInfo } from '../../preload/document'
import { formatDate, formatNumber, plural, t } from '../../i18n'
import './drafts-dialog.css'

const api = (window as unknown as { blattwerk: BlattwerkApi }).blattwerk.doc

const fmtDate = (ms: number) => formatDate(ms, { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
const fmtSize = (n: number) =>
  n < 1024 ? plural('renderer.drafts.bytes', n) : t('renderer.drafts.kilobytes', { n: formatNumber(n / 1024, { maximumFractionDigits: 1 }) })

export async function openDraftsDialog() {
  document.querySelector('.bw-drafts')?.remove()
  const box = document.createElement('div')
  box.className = 'modal bw-drafts in'
  box.innerHTML = `<div class="modal-dialog" role="dialog" aria-label="${t('renderer.drafts.title')}">
    <h2>${t('renderer.drafts.title')}</h2>
    <p class="hint">${t('renderer.drafts.hint')}</p>
    <ul class="bw-drafts-list"></ul>
    <div class="bw-drafts-buttons"><button type="button" data-folder>${t('renderer.drafts.openFolder')}</button><button type="button" data-close>${t('renderer.drafts.close')}</button></div>
  </div>`
  document.body.appendChild(box)
  const list = box.querySelector('ul')!
  const close = () => box.remove()
  box.querySelector('[data-close]')!.addEventListener('click', close)
  box.querySelector('[data-folder]')!.addEventListener('click', () => api.draftFolder())
  box.addEventListener('keydown', (e) => e.key === 'Escape' && close())

  function render(drafts: DraftInfo[]) {
    list.replaceChildren()
    if (!drafts.length) {
      list.appendChild(Object.assign(document.createElement('li'), { className: 'empty', textContent: t('renderer.drafts.none') }))
      return
    }
    for (const d of drafts) {
      const li = document.createElement('li')
      li.className = 'bw-draft'
      li.dataset.file = d.file
      const info = document.createElement('div')
      info.className = 'info'
      const name = Object.assign(document.createElement('strong'), { textContent: d.name })
      const meta = Object.assign(document.createElement('span'), { className: 'meta', textContent: `${fmtDate(d.time)} · ${fmtSize(d.size)}` })
      const preview = Object.assign(document.createElement('span'), { className: 'preview', textContent: d.preview || t('renderer.drafts.empty') })
      info.append(name, meta, preview)
      const open = Object.assign(document.createElement('button'), { type: 'button', textContent: t('renderer.drafts.open'), className: 'primary' })
      const del = Object.assign(document.createElement('button'), { type: 'button', textContent: t('renderer.drafts.delete') })
      open.addEventListener('click', async () => render(await api.openDraft(d.file)))
      del.addEventListener('click', async () => render(await api.deleteDraft(d.file)))
      li.append(info, open, del)
      list.appendChild(li)
    }
  }
  render(await api.drafts())
  ;(box.querySelector('[data-close]') as HTMLElement).focus()
}
