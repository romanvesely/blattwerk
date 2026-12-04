// Preferences window: areas on the left, controls on the right, search across all areas.
// Every change is written at once (main process) and reaches all windows as an event.

import { areas, type Area, type Control } from '../../prefs/form'
import { prefAt, type Prefs } from '../../prefs/schema'
import type { BlattwerkApi } from '../../preload/preload'
import { openDraftsDialog } from '../document/drafts-dialog'
import { t, type Key } from '../../i18n'

const api = (window as unknown as { blattwerk: BlattwerkApi }).blattwerk.prefs
const nav = document.getElementById('prefs-nav')!
const main = document.getElementById('prefs-main')!
const search = document.getElementById('prefs-search') as HTMLInputElement

let prefs: Prefs = api.current()
let external: Record<string, unknown> = {}
let themes: string[] = []
// static texts of prefs.html: data-i18n (text), data-i18n-placeholder, data-i18n-label (aria-label)
for (const e of document.querySelectorAll<HTMLElement>('[data-i18n]')) e.textContent = t(e.dataset.i18n as Key)
for (const e of document.querySelectorAll<HTMLInputElement>('[data-i18n-placeholder]')) e.placeholder = t(e.dataset.i18nPlaceholder as Key)
for (const e of document.querySelectorAll<HTMLElement>('[data-i18n-label]')) e.setAttribute('aria-label', t(e.dataset.i18nLabel as Key))

const AREAS = areas()
let area = AREAS[0].id

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, text?: string) => {
  const e = document.createElement(tag)
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v)
  if (text !== undefined) e.textContent = text
  return e
}

function select(options: [string | number, string][], value: unknown, onChange: (v: string) => void) {
  const s = el('select')
  for (const [v, label] of options) {
    const o = el('option', { value: String(v) }, label)
    if (String(v) === String(value)) o.selected = true
    s.appendChild(o)
  }
  s.addEventListener('change', () => onChange(s.value))
  return s
}

function control(c: Control): HTMLElement {
  const row = el('div', { class: 'pref' })
  const label = el('label', { class: 'label' })
  label.append(c.label)
  if (c.inactive) label.appendChild(el('span', { class: 'tag', title: t('prefs.inactiveTitle') }, t('prefs.inactive')))
  if (c.reload) label.appendChild(el('span', { class: 'tag reload' }, t('prefs.reload')))
  const box = el('div', { class: 'control' })
  row.append(label, box)
  const id = 'c' + Math.random().toString(36).slice(2)

  const setValue = (v: unknown) => {
    if (c.kind === 'external') api.setExternal(c.key, v).then((x) => (external[c.key] = x))
    else if ('path' in c) api.set(c.path, v).then((p) => (prefs = p))
  }

  if (c.kind === 'button') {
    row.classList.add('button')
    const b = el('button', { class: 'action', 'data-action': c.action }, c.label)
    label.replaceChildren()
    label.style.display = 'none'
    box.appendChild(b)
    const done = el('span', { class: 'done' })
    box.appendChild(done)
    b.addEventListener('click', async () => {
      if (c.action === 'drafts.open') return openDraftsDialog()
      done.textContent = '…'
      const r = await api.action(c.action)
      if (r) return report(r, done)
      done.textContent = t('prefs.done')
      setTimeout(() => (done.textContent = ''), 1500)
    })
    return row
  }

  const kind = c.kind === 'external' ? c.type : c.kind
  const value = c.kind === 'external' ? external[c.key] : prefAt(prefs, c.path)
  if (c.kind === 'external') row.dataset.external = c.key
  else row.dataset.path = c.path
  label.htmlFor = id
  switch (kind) {
    case 'bool': {
      row.classList.add('bool')
      const i = el('input', { type: 'checkbox', id }) as HTMLInputElement
      i.checked = !!value
      i.addEventListener('change', () => setValue(i.checked))
      box.appendChild(i)
      break
    }
    case 'select': {
      const opts: [string | number, string][] =
        c.kind === 'select' ? c.options : c.kind === 'external' && c.options ? c.options : themes.map((t) => [t, t])
      const numeric = opts.length > 0 && typeof opts[0][0] === 'number'
      const s = select(opts, value, (v) => setValue(numeric ? Number(v) : v))
      s.id = id
      box.appendChild(s)
      break
    }
    case 'number': {
      const n = c as Extract<Control, { kind: 'number' }>
      const i = el('input', { type: 'number', id, min: String(n.min), max: String(n.max), step: String(n.step ?? 1) }) as HTMLInputElement
      i.value = String(value)
      i.addEventListener('change', () => {
        const v = Math.min(n.max, Math.max(n.min, Number(i.value) || 0))
        i.value = String(v)
        setValue(v)
      })
      box.appendChild(i)
      if (n.unit) box.appendChild(el('span', {}, n.unit))
      if (n.zero) row.appendChild(el('div', { class: 'hint' }, n.zero))
      break
    }
    case 'text':
    case 'folder': {
      const i = el('input', { type: 'text', id }) as HTMLInputElement
      i.value = String(value ?? '')
      if (c.kind === 'text' && c.placeholder) i.placeholder = c.placeholder
      i.addEventListener('change', () => setValue(i.value))
      box.appendChild(i)
      if (kind === 'folder') {
        const b = el('button', {}, t('prefs.choose'))
        b.addEventListener('click', async () => {
          const p = await api.chooseFolder(i.value)
          if (p) {
            i.value = p
            setValue(p)
          }
        })
        box.appendChild(b)
      }
      break
    }
  }
  if (c.hint) row.appendChild(el('div', { class: 'hint' }, c.hint))
  return row
}

/** Result of an action with output (uploader test) as a dialog over the window. */
function report(r: { title: string; body: string; ok: boolean }, done: HTMLElement) {
  done.textContent = ''
  const box = el('div', { class: 'modal bw-report' + (r.ok ? ' ok' : ' failed'), role: 'dialog', id: 'bw-action-report' })
  const ok = el('button', { class: 'btn btn-primary' }, t('prefs.ok'))
  box.append(el('h3', {}, r.title), el('pre', {}, r.body), ok)
  ok.addEventListener('click', () => box.remove())
  document.body.appendChild(box)
  ok.focus()
}

function renderArea(a: Area, withTitle = false) {
  const frag = document.createDocumentFragment()
  if (withTitle) frag.appendChild(el('h2', {}, a.title))
  for (const g of a.groups) {
    const sec = el('section', { class: 'group' })
    sec.appendChild(el('h3', {}, g.title))
    for (const c of g.controls) sec.appendChild(control(c))
    frag.appendChild(sec)
  }
  return frag
}

function render() {
  nav.replaceChildren(
    ...AREAS.map((a) => {
      const b = el('button', { class: 'nav-group-item' + (a.id === area ? ' active' : ''), role: 'tab', 'data-area': a.id }, a.title)
      b.addEventListener('click', () => {
        area = a.id
        search.value = ''
        render()
      })
      return b
    }),
  )
  const q = search.value.trim().toLowerCase()
  main.replaceChildren()
  main.dataset.area = q ? '' : area
  if (!q) {
    main.appendChild(renderArea(AREAS.find((a) => a.id === area)!))
    return
  }
  // search: all areas, only matching controls
  for (const a of AREAS) {
    const hits = a.groups
      .map((g) => ({ ...g, controls: g.controls.filter((c) => (c.label + ' ' + g.title + ' ' + (c.hint ?? '')).toLowerCase().includes(q)) }))
      .filter((g) => g.controls.length)
    if (hits.length) main.appendChild(renderArea({ ...a, groups: hits }, true))
  }
  if (!main.children.length) main.appendChild(el('p', { class: 'empty' }, t('prefs.noMatch')))
}

search.addEventListener('input', render)
api.onChange((p) => {
  prefs = p
})

const externalKeys = AREAS.flatMap((a) => a.groups.flatMap((g) => g.controls)).flatMap((c) => (c.kind === 'external' ? [c.key] : []))
api.external(externalKeys).then((r) => {
  external = r.values
  themes = r.themes
  render()
  document.body.dataset.ready = ''
})
