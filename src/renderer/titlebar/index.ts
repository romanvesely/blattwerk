// Title bar of the unibody window style: a drag area with the file name. On Linux and Windows
// ('custom') it also carries the menu button and the window buttons; on macOS ('mac') the system
// draws its buttons on the left and the menu stays in the system menu bar. Classic windows
// ('native') have no title bar of their own.
//
// The application menu opens from the menu button, a right click on the bar and a lone Alt key.
// Its shortcuts work without a menu bar: they run through the renderer (modes.ts in main) or are
// registered on the window's menu, which a frameless window keeps.

import type { BlattwerkApi } from '../../preload/preload'
import type { Chrome } from '../../main/window-frame'
import { bodyClasses } from '../../main/window-frame'
import { t } from '../../i18n'
import './titlebar.css'

const svg = (w: number, body: string) =>
  `<svg width="${w}" height="${w}" viewBox="0 0 ${w} ${w}" fill="none" stroke="currentColor" stroke-width="1" aria-hidden="true">${body}</svg>`
const ICONS = {
  menu: svg(14, '<path d="M2 3.5h10M2 7h10M2 10.5h10" stroke-linecap="round" stroke-width="1.2"/>'),
  min: svg(10, '<path d="M0 5.5h10"/>'),
  max: svg(10, '<rect x="0.5" y="0.5" width="9" height="9"/>'),
  restore: svg(10, '<rect x="0.5" y="2.5" width="7" height="7"/><path d="M2.5 2.5v-2h7v7h-2"/>'),
  close: svg(10, '<path d="M0.5 0.5l9 9M9.5 0.5l-9 9"/>'),
}

function button(id: string, icon: keyof typeof ICONS, label: string) {
  const b = document.createElement('span')
  b.id = id
  b.className = 'btn toolbar-icon'
  b.setAttribute('role', 'button')
  b.setAttribute('aria-label', label)
  b.title = label
  b.innerHTML = ICONS[icon]
  return b
}

/** The bar for `chrome`, or null for classic windows. */
export function buildTitleBar(chrome: Chrome): HTMLElement | null {
  if (chrome === 'native') return null
  const bar = document.createElement('div')
  bar.id = 'top-titlebar'
  bar.className = 'stopselect'
  const left = document.createElement('div')
  left.id = 'w-titlebar-left'
  const title = document.createElement('div')
  title.id = 'w-titlebar-title'
  title.innerHTML = '<span class="bw-title-dirty" hidden>•</span><span class="bw-title-name"></span>'
  bar.append(left, title)
  if (chrome === 'custom') {
    left.append(button('w-menu-btn', 'menu', t('renderer.titlebar.menu')))
    const right = document.createElement('div')
    right.id = 'w-titlebar-right'
    const restore = button('w-restore', 'restore', t('renderer.titlebar.restore'))
    restore.hidden = true
    right.append(
      button('w-min', 'min', t('renderer.titlebar.minimize')),
      button('w-max', 'max', t('renderer.titlebar.maximize')),
      restore,
      button('w-close', 'close', t('renderer.titlebar.close')),
    )
    bar.append(right)
  }
  return bar
}

export function initTitleBar(api: BlattwerkApi) {
  const chrome = api.win.chrome()
  const body = document.body
  body.classList.remove('native-window')
  body.classList.add(...bodyClasses(chrome))
  const bar = buildTitleBar(chrome)
  if (!bar) return
  body.insertBefore(bar, body.firstChild)
  const $ = (id: string) => bar.querySelector<HTMLElement>('#' + id)

  api.win.onState((s) => {
    bar.querySelector('.bw-title-name')!.textContent = s.name
    bar.querySelector<HTMLElement>('.bw-title-dirty')!.hidden = !s.dirty
    body.classList.toggle('bw-fullscreen', s.fullScreen)
    body.classList.toggle('bw-maximized', s.maximized)
    const max = $('w-max')
    const restore = $('w-restore')
    if (max && restore) {
      max.hidden = s.maximized
      restore.hidden = !s.maximized
    }
  })

  // the bar keeps its size when the page is zoomed
  const zoom = () => document.documentElement.style.setProperty('--bw-zoom', String(api.win.zoomFactor()))
  zoom()
  window.addEventListener('resize', zoom)

  if (chrome !== 'custom') return
  const menuButton = $('w-menu-btn')!
  const openMenu = () => {
    const r = menuButton.getBoundingClientRect()
    api.win.menu({ x: r.left, y: r.bottom })
  }
  menuButton.addEventListener('click', openMenu)
  $('w-min')!.addEventListener('click', () => api.win.control('minimize'))
  $('w-max')!.addEventListener('click', () => api.win.control('maximize'))
  $('w-restore')!.addEventListener('click', () => api.win.control('maximize'))
  $('w-close')!.addEventListener('click', () => api.win.control('close'))
  // the system usually takes clicks on the drag area itself (double click, right click; see
  // window-chrome.ts in main); these cover the places where the page gets them
  bar.addEventListener('dblclick', (e) => {
    if (!(e.target as Element).closest('.btn')) api.win.control('maximize', true)
  })
  bar.addEventListener('contextmenu', (e) => {
    e.preventDefault()
    api.win.menu()
  })

  // a lone Alt (pressed and released without another key or a click) opens the menu
  let alt = false
  window.addEventListener('keydown', (e) => {
    if (e.key !== 'Alt') alt = false
    else if (!e.repeat) alt = !e.ctrlKey && !e.shiftKey && !e.metaKey
  }, true)
  window.addEventListener('keyup', (e) => {
    if (e.key === 'Alt' && alt) openMenu()
    alt = false
  }, true)
  window.addEventListener('mousedown', () => (alt = false), true)
  window.addEventListener('blur', () => (alt = false))
}
