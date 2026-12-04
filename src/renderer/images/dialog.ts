// Small dialogs and notices for image actions, in the Bootstrap shape themes know
// (div.modal > .modal-dialog > .modal-content with header, body, footer).

import { lastSep } from '../../platform'

export interface DialogOptions {
  id?: string
  title: string
  text?: string
  /** preformatted text (command output) */
  pre?: string
  /** an input field with this value */
  input?: string
  buttons: string[]
  /** index of the primary button (Enter) */
  primary?: number
}

/** Resolves with the index of the chosen button (-1 = closed with Esc) and the input value. */
export function dialog(o: DialogOptions): Promise<{ button: number; value: string }> {
  return new Promise((done) => {
    const back = document.createElement('div')
    back.className = 'modal-backdrop fade in bw-image-backdrop'
    const modal = document.createElement('div')
    modal.className = 'modal fade in bw-image-dialog'
    modal.setAttribute('role', 'dialog')
    if (o.id) modal.id = o.id
    modal.innerHTML = '<div class="modal-dialog"><div class="modal-content"><div class="modal-header"><h4 class="modal-title"></h4></div><div class="modal-body"></div><div class="modal-footer"></div></div></div>'
    modal.querySelector('.modal-title')!.textContent = o.title
    const body = modal.querySelector('.modal-body')!
    if (o.text) body.appendChild(Object.assign(document.createElement('p'), { textContent: o.text }))
    if (o.pre !== undefined) body.appendChild(Object.assign(document.createElement('pre'), { textContent: o.pre }))
    let input: HTMLInputElement | null = null
    if (o.input !== undefined) {
      input = Object.assign(document.createElement('input'), { type: 'text', className: 'form-control', value: o.input })
      body.appendChild(input)
    }
    const primary = o.primary ?? o.buttons.length - 1
    const close = (button: number) => {
      back.remove()
      modal.remove()
      done({ button, value: input?.value ?? '' })
    }
    o.buttons.forEach((label, i) => {
      const b = document.createElement('button')
      b.type = 'button'
      b.className = 'btn ' + (i === primary ? 'btn-primary' : 'btn-default')
      b.dataset.index = String(i)
      b.textContent = label
      b.addEventListener('click', () => close(i))
      modal.querySelector('.modal-footer')!.appendChild(b)
    })
    modal.addEventListener('keydown', (e) => {
      e.stopPropagation()
      if (e.key === 'Escape') close(-1)
      else if (e.key === 'Enter') {
        e.preventDefault()
        close(primary)
      }
    })
    document.body.append(back, modal)
    setTimeout(() => (input ?? (modal.querySelector('.btn-primary') as HTMLElement)).focus())
    if (input) {
      // select the name without extension
      const v = input.value
      const dot = v.lastIndexOf('.')
      const sep = lastSep(v)
      input.setSelectionRange(sep + 1, dot > sep ? dot : v.length)
    }
  })
}

let toastTimer: ReturnType<typeof setTimeout> | undefined

/** Short message at the bottom of the window. */
export function toast(text: string, error = false) {
  let el = document.getElementById('bw-image-toast')
  if (!el) {
    el = document.createElement('div')
    el.id = 'bw-image-toast'
    el.setAttribute('role', 'status')
    document.body.appendChild(el)
  }
  el.textContent = text
  el.classList.toggle('error', error)
  el.hidden = false
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => (el!.hidden = true), error ? 8000 : 4000)
}
