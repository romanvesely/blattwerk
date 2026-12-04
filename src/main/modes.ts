// View modes in the main process: menu entries (View, preferences, web search), focus and
// typewriter mode for all windows, zoom (kept in settings.json under `zoom`), full screen,
// always on top and read-only questions (links: files/link-open.ts).

import { app, BrowserWindow, dialog, ipcMain, shell, type MenuItemConstructorOptions, type WebPreferences } from 'electron'
import { getPrefs, onPrefsChanged, openPrefsWindow, readKey, saveKey, setPref } from './prefs'
import { conf, openConf, resetConf, watchConf } from './conf'
import { matchAccelerator, type KeyInput } from '../prefs/keys'
import { menuLabel, t } from '../i18n'
import { applyMenuBar } from './window-chrome'

export interface ModesHost {
  rebuildMenu(): void
}

let host: ModesHost
const state = { focus: false, typewriter: false }
const ZOOM_STEPS = [0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3]
let zoom = (() => {
  const z = readKey('zoom')
  return typeof z === 'number' && z >= 0.5 && z <= 3 ? z : 1
})()

const focused = () => BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0]
const send = (cmd: string) => (_i: unknown, w?: unknown) => ((w as BrowserWindow | undefined) ?? focused())?.webContents.send('cmd', cmd)
const editorWindows = () => BrowserWindow.getAllWindows().filter((w) => !w.webContents.getURL().includes('prefs.html'))

function setModes(part: Partial<typeof state>) {
  Object.assign(state, part)
  for (const w of editorWindows()) w.webContents.send('mode:state', state)
  host.rebuildMenu()
}

export function setZoom(how: 'in' | 'out' | 'reset') {
  if (how === 'reset') zoom = 1
  else {
    const i = ZOOM_STEPS.findIndex((z) => z >= zoom - 1e-6)
    const k = how === 'in' ? (ZOOM_STEPS[i] > zoom + 1e-6 ? i : i + 1) : i - 1
    zoom = ZOOM_STEPS[Math.max(0, Math.min(ZOOM_STEPS.length - 1, k))]
  }
  saveKey('zoom', zoom)
  for (const w of editorWindows()) {
    w.webContents.setZoomFactor(zoom)
    w.webContents.send('mode:zoomed', zoom)
  }
}

/** Extra webPreferences for editor windows (fonts from conf.user.json). */
export function windowPreferences(): WebPreferences {
  const f = conf().defaultFontFamily
  const fonts = Object.fromEntries(Object.entries(f).filter(([, v]) => v))
  return Object.keys(fonts).length ? { defaultFontFamily: fonts } : {}
}

// Menu shortcuts with their own click run through the window's key events (renderer -> main),
// not through native accelerators: the same path for real and scripted keys, key bindings from
// conf.user.json need no restart, and they work without a visible menu bar. The menu still
// shows them. Roles that act on the window or the app go the same way; the editing roles (cut,
// copy, paste, select all) are handled by the page itself.
type Click = (item: unknown, win: BrowserWindow) => unknown
let routes: { accelerator: string; click: Click }[] = []
const ROLE_CLICKS: Partial<Record<NonNullable<MenuItemConstructorOptions['role']>, Click>> = {
  close: (_i, win) => win.close(),
  quit: () => app.quit(),
  toggleDevTools: (_i, win) => win.webContents.toggleDevTools(),
}

/** Takes over the accelerators of `template` (in place); call after key bindings are applied. */
export function routeAccelerators(template: MenuItemConstructorOptions[]) {
  routes = []
  const walk = (items: MenuItemConstructorOptions[]) => {
    for (const it of items) {
      if (Array.isArray(it.submenu)) walk(it.submenu)
      else if (!it.accelerator || it.registerAccelerator === false || it.enabled === false) continue
      else if (it.click && !it.role) {
        routes.push({ accelerator: String(it.accelerator), click: it.click as unknown as Click })
        it.registerAccelerator = false
      } else if (it.role && ROLE_CLICKS[it.role]) {
        routes.push({ accelerator: String(it.accelerator), click: ROLE_CLICKS[it.role]! })
        it.registerAccelerator = false
      }
    }
  }
  walk(template)
}

/** Called for every new editor window. */
export function attachWindow(win: BrowserWindow) {
  applyMenuBar(win, conf().autoHideMenuBar)
  win.webContents.on('did-finish-load', () => {
    win.webContents.setZoomFactor(zoom)
    win.webContents.send('mode:state', state)
  })
  win.webContents.on('console-message', (e) => {
    if (getPrefs().general.debug && !process.env.BLATTWERK_LOG) console.log('[renderer]', e.message)
  })
}

export function setupModes(h: ModesHost) {
  host = h
  ipcMain.on('mode:set', (_e, s: Partial<typeof state>) => setModes(s))
  ipcMain.on('menu:key', (e, input: KeyInput) => {
    const r = routes.find((x) => matchAccelerator(x.accelerator, input))
    const win = BrowserWindow.fromWebContents(e.sender)
    e.returnValue = !!(r && win)
    if (r && win) setImmediate(() => r.click(undefined, win))
  })
  ipcMain.on('mode:zoom', (_e, how: 'in' | 'out' | 'reset') => setZoom(how))
  ipcMain.handle('mode:askReadOnly', async (e) => {
    if (process.env.BLATTWERK_HEADLESS) return 1
    const w = BrowserWindow.fromWebContents(e.sender)!
    const r = await dialog.showMessageBox(w, {
      type: 'question',
      buttons: [t('dialogs.button.save'), t('dialogs.button.continueWithoutSaving'), t('dialogs.button.cancel')],
      defaultId: 0,
      cancelId: 2,
      message: t('dialogs.readOnly.save'),
      detail: t('dialogs.readOnly.detail'),
    })
    return r.response
  })
  ipcMain.on('mode:readOnly', () => host.rebuildMenu())
  onPrefsChanged((p, old) => {
    if (p.appearance.statusBar !== old.appearance.statusBar || p.appearance.toolbar !== old.appearance.toolbar) host.rebuildMenu()
  })
  watchConf(() => {
    for (const w of editorWindows()) applyMenuBar(w, conf().autoHideMenuBar)
    host.rebuildMenu()
  })
}

/** Entries for the menu View. */
export function modeMenuItems(): MenuItemConstructorOptions[] {
  const p = getPrefs()
  const win = focused()
  return [
    { id: 'view-source', ...menuLabel('menu.view.sourceMode'), accelerator: 'CmdOrCtrl+/', click: send('mode:source') },
    { id: 'view-focus', ...menuLabel('menu.view.focusMode'), type: 'checkbox', checked: state.focus, accelerator: 'F8', click: () => setModes({ focus: !state.focus }) },
    {
      id: 'view-typewriter', ...menuLabel('menu.view.typewriterMode'), type: 'checkbox', checked: state.typewriter, accelerator: 'F9',
      click: () => setModes({ typewriter: !state.typewriter }),
    },
    { id: 'view-read-only', ...menuLabel('menu.view.readOnly'), click: send('mode:readonly') },
    { type: 'separator' },
    { id: 'view-status-bar', ...menuLabel('menu.view.statusBar'), type: 'checkbox', checked: p.appearance.statusBar, click: () => setPref('appearance.statusBar', !getPrefs().appearance.statusBar) },
    { id: 'view-toolbar', ...menuLabel('menu.view.toolbar'), type: 'checkbox', checked: p.appearance.toolbar, click: () => setPref('appearance.toolbar', !getPrefs().appearance.toolbar) },
    { type: 'separator' },
    { id: 'view-zoom-reset', ...menuLabel('menu.view.actualSize'), accelerator: 'CmdOrCtrl+Shift+0', click: () => setZoom('reset') },
    { id: 'view-zoom-in', ...menuLabel('menu.view.zoomIn'), accelerator: 'CmdOrCtrl+Shift+=', click: () => setZoom('in') },
    { id: 'view-zoom-out', ...menuLabel('menu.view.zoomOut'), accelerator: 'CmdOrCtrl+Shift+-', click: () => setZoom('out') },
    { type: 'separator' },
    { id: 'view-full-screen', ...menuLabel('menu.view.fullScreen'), accelerator: 'F11', click: (_i, w) => { const b = (w as BrowserWindow | undefined) ?? focused(); b?.setFullScreen(!b.isFullScreen()) } },
    {
      id: 'view-always-on-top', ...menuLabel('menu.view.alwaysOnTop'), type: 'checkbox', checked: !!win?.isAlwaysOnTop(),
      click: (_i, w) => { const b = (w as BrowserWindow | undefined) ?? focused(); b?.setAlwaysOnTop(!b.isAlwaysOnTop()); host.rebuildMenu() },
    },
  ]
}

/** Entries for the menu File: preferences. */
export function prefsMenuItems(): MenuItemConstructorOptions[] {
  return [
    { id: 'file-preferences', ...menuLabel('menu.file.preferences'), accelerator: 'CmdOrCtrl+,', click: () => openPrefsWindow() },
    { id: 'file-advanced-open', ...menuLabel('menu.file.advanced.open'), click: () => openConf() },
    { id: 'file-advanced-reset', ...menuLabel('menu.file.advanced.reset'), click: () => { resetConf(); host.rebuildMenu() } },
  ]
}

/** Edit → Search Selection on the Web (services from conf.user.json). */
export function searchMenuItems(): MenuItemConstructorOptions[] {
  const services = conf().searchService
  if (!services.length) return []
  return [
    {
      id: 'edit-web-search',
      ...menuLabel('menu.edit.webSearch'),
      submenu: services.map(([label, url]) => ({
        label,
        click: async () => {
          const w = focused()
          if (!w) return
          const text = String(await w.webContents.executeJavaScript('String(window.getSelection() || "")')).trim()
          if (text) shell.openExternal(url.replace('%s', encodeURIComponent(text)))
        },
      })),
    },
  ]
}
