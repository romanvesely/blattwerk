// Small DOM helpers for the sidebar.

import { formatDate } from '../../i18n'

type Attrs = Record<string, string | number | boolean | null | undefined>

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...kids: (Node | string | null | false)[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag)
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue
    if (k === 'class') el.className = String(v)
    else el.setAttribute(k, v === true ? '' : String(v))
  }
  for (const k of kids) if (k !== null && k !== false) el.append(k)
  return el
}

/** Text with the characters at `positions` wrapped in <b>. */
export function highlighted(text: string, positions: number[], offset = 0): DocumentFragment {
  const f = document.createDocumentFragment()
  const set = new Set(positions.map((p) => p - offset))
  let run = ''
  let bold = false
  const flush = () => {
    if (!run) return
    f.append(bold ? h('b', {}, run) : run)
    run = ''
  }
  for (let i = 0; i < text.length; i++) {
    const b = set.has(i)
    if (b !== bold) {
      flush()
      bold = b
    }
    run += text[i]
  }
  flush()
  return f
}

export interface MenuItem {
  label: string
  key?: string
  disabled?: boolean
  checked?: boolean
  action?: () => void
}
export type MenuEntry = MenuItem | 'divider'

let openMenu: HTMLElement | null = null

export function closeMenu() {
  openMenu?.remove()
  openMenu = null
}

/** Context or dropdown menu in the Bootstrap shape themes know: ul.dropdown-menu.context-menu > li > a. */
export function showMenu(x: number, y: number, entries: MenuEntry[], id = 'bw-context-menu') {
  closeMenu()
  const ul = h('ul', { id, class: 'dropdown-menu context-menu', role: 'menu' })
  for (const e of entries) {
    if (e === 'divider') {
      ul.append(h('li', { class: 'divider' }))
      continue
    }
    const a = h('a', { role: 'menuitem', 'data-key': e.key ?? null }, (e.checked ? '✓ ' : '') + e.label)
    const li = h('li', { class: e.disabled ? 'disabled' : null }, a)
    if (!e.disabled && e.action) li.addEventListener('mousedown', (ev) => {
      ev.preventDefault()
      closeMenu()
      e.action!()
    })
    ul.append(li)
  }
  document.body.append(ul)
  ul.style.display = 'block'
  const r = ul.getBoundingClientRect()
  ul.style.left = Math.max(0, Math.min(x, innerWidth - r.width - 4)) + 'px'
  ul.style.top = Math.max(0, Math.min(y, innerHeight - r.height - 4)) + 'px'
  openMenu = ul
}

addEventListener('mousedown', (e) => {
  if (openMenu && !openMenu.contains(e.target as Node)) closeMenu()
})
addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeMenu()
})
addEventListener('blur', closeMenu)

export function formatTime(ms: number): string {
  const d = new Date(ms)
  const now = new Date()
  if (d.toDateString() === now.toDateString()) return formatDate(d, { hour: '2-digit', minute: '2-digit' })
  return formatDate(d, { day: '2-digit', month: '2-digit', year: 'numeric' })
}

// path helpers that know Windows separators
export { baseName, dirName, isInside } from '../../platform'
