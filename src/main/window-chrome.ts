// Editor window chrome: the window style of this session, the title bar's state (file name,
// unsaved mark, maximized, full screen) and its requests (window buttons, the application menu
// as a popup). The pure decisions are in window-frame.ts.

import { BrowserWindow, Menu, ipcMain } from 'electron'
import { getPrefs } from './prefs'
import { autoHideMenuBar, frameOptions, windowChrome, type Chrome } from './window-frame'

export interface TitleBarState {
  name: string
  dirty: boolean
  maximized: boolean
  fullScreen: boolean
}

// a change in the preferences takes effect after a restart: the style is fixed on first use
let style: 'unibody' | 'classic' | null = null
const sessionStyle = () => (style ??= getPrefs().appearance.windowStyle)
export const chrome = (): Chrome => windowChrome(sessionStyle(), process.platform)
export const editorFrameOptions = () => frameOptions(sessionStyle(), process.platform)

/** conf.user.json autoHideMenuBar on a window; turned off, the menu bar shows again at once. */
export function applyMenuBar(win: BrowserWindow, confValue: boolean) {
  if (chrome() !== 'native') return
  const hide = autoHideMenuBar(chrome(), confValue)
  win.setAutoHideMenuBar(hide)
  win.setMenuBarVisibility(!hide)
}

const titles = new WeakMap<BrowserWindow, { name: string; dirty: boolean }>()
/** time of the last maximize or restore, per window */
const sizedAt = new WeakMap<BrowserWindow, number>()

function sendState(win: BrowserWindow) {
  if (win.isDestroyed()) return
  const t = titles.get(win) ?? { name: '', dirty: false }
  const s: TitleBarState = { ...t, maximized: win.isMaximized(), fullScreen: win.isFullScreen() }
  win.webContents.send('win:state', s)
}

/** File name and unsaved mark for the title bar (the system title is set by the caller). */
export function setTitleBar(win: BrowserWindow, name: string, dirty: boolean) {
  titles.set(win, { name, dirty })
  sendState(win)
}

/** Opens the application menu as a popup; without a position at the mouse pointer. */
function popupMenu(win: BrowserWindow, at?: { x: number; y: number }) {
  const menu = Menu.getApplicationMenu()
  if (!menu) return
  // the page reports CSS pixels; the popup wants window coordinates
  const z = win.webContents.getZoomFactor()
  menu.popup(at ? { window: win, x: Math.round(at.x * z), y: Math.round(at.y * z) } : { window: win })
}

/** Called for every new editor window. */
export function attachChrome(win: BrowserWindow) {
  const send = () => sendState(win)
  const sized = () => (sizedAt.set(win, Date.now()), send())
  win.on('maximize', sized)
  win.on('unmaximize', sized)
  win.on('enter-full-screen', send)
  win.on('leave-full-screen', send)
  win.webContents.on('did-finish-load', send)
  // right click on the drag area: the system would show its window menu (Windows, Linux)
  if (chrome() === 'custom') {
    win.on('system-context-menu', (e) => {
      e.preventDefault()
      popupMenu(win)
    })
  }
}

export function setupChrome() {
  ipcMain.on('win:chrome', (e) => (e.returnValue = chrome()))
  ipcMain.on('win:control', (e, action: 'minimize' | 'maximize' | 'close', doubleClick: boolean) => {
    const win = BrowserWindow.fromWebContents(e.sender)
    if (!win) return
    if (action === 'minimize') win.minimize()
    else if (action === 'maximize') {
      // a double click the system already answered must not undo it
      if (doubleClick && Date.now() - (sizedAt.get(win) ?? 0) < 500) return
      if (win.isMaximized()) win.unmaximize()
      else win.maximize()
    } else if (action === 'close') win.close()
  })
  ipcMain.on('win:menu', (e, at?: { x: number; y: number }) => {
    const win = BrowserWindow.fromWebContents(e.sender)
    if (win) popupMenu(win, at)
  })
}
