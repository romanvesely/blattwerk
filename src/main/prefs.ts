// Preferences in the main process: typed read API for the rest of the app, writes under the key
// `prefs` in settings.json (only that key, atomically), change events to all windows, and the
// preferences window (Ctrl+,).
//
// Reading elsewhere in main:   import { getPrefs, onPrefsChanged } from './prefs'
// Reading in a renderer:        window.blattwerk.prefs.current() / .onChange(cb)

import { BrowserWindow, dialog, ipcMain, Menu } from 'electron'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { settingsPath } from './files/settings'
import { fileSettings, updateFileSettings } from './files'
import { clearRecent } from './files/settings'
import { mergePrefs, validPref } from '../prefs/merge'
import { withPref, type Prefs } from '../prefs/schema'
import type { Action, ExternalKey } from '../prefs/form'
import { conf, openConf, resetConf, setConf } from './conf'
import { applyPrefs } from '../editor/nodes/options'
import { testUploader } from './images'
import { t } from '../i18n'

export type { Prefs } from '../prefs/schema'

function readAll(): Record<string, unknown> {
  try {
    return JSON.parse(readFileSync(settingsPath(), 'utf8'))
  } catch {
    return {}
  }
}

/** Replaces only `key` in the settings file (atomically). */
export function saveKey(key: string, value: unknown) {
  const file = settingsPath()
  mkdirSync(dirname(file), { recursive: true })
  const tmp = file + `.${key}.tmp`
  writeFileSync(tmp, JSON.stringify({ ...readAll(), [key]: value }, null, 2) + '\n')
  renameSync(tmp, file)
}
export const readKey = (key: string): unknown => readAll()[key]

const writePrefs = (p: Prefs) => saveKey('prefs', p)

let prefs: Prefs | null = null
const listeners: ((p: Prefs, old: Prefs) => void)[] = []

export function getPrefs(): Prefs {
  if (!prefs) {
    prefs = mergePrefs(readAll().prefs)
    applyPrefs(prefs) // the export reads the Markdown preferences from options.ts
  }
  return prefs
}

export function onPrefsChanged(cb: (p: Prefs, old: Prefs) => void) {
  listeners.push(cb)
}

function changed(next: Prefs) {
  const old = getPrefs()
  prefs = next
  applyPrefs(next)
  writePrefs(next)
  for (const w of BrowserWindow.getAllWindows()) w.webContents.send('prefs:changed', next)
  for (const l of listeners) l(next, old)
}

export function setPref(path: string, value: unknown) {
  if (!validPref(path, value)) throw new Error(`invalid value for ${path}: ${JSON.stringify(value)}`)
  changed(withPref(getPrefs(), path, value))
}

export function hideNotice(id: string) {
  const p = getPrefs()
  if (!p.hiddenNotices.includes(id)) changed({ ...p, hiddenNotices: [...p.hiddenNotices, id] })
}

export interface PrefsHost {
  themeNames(): string[]
  themeChoice(): { light: string; dark: string }
  chooseTheme(mode: 'light' | 'dark', name: string): void
  openThemeFolder(): void
}

let host: PrefsHost
let win: BrowserWindow | null = null

export function openPrefsWindow() {
  if (win && !win.isDestroyed()) return win.focus()
  win = new BrowserWindow({
    width: 900,
    height: 680,
    title: t('prefs.windowTitle'),
    show: !process.env.BLATTWERK_HIDDEN,
    autoHideMenuBar: true,
    webPreferences: { preload: join(__dirname, '../preload/preload.cjs'), sandbox: true, contextIsolation: true },
  })
  win.setMenu(null)
  win.on('closed', () => (win = null))
  if (process.env.BLATTWERK_DEV_URL) win.loadURL(new URL('prefs.html', process.env.BLATTWERK_DEV_URL).href)
  else win.loadFile(join(__dirname, '../renderer/prefs.html'))
  return win
}

export const prefsWindow = () => (win && !win.isDestroyed() ? win : null)

function externalValue(key: ExternalKey): unknown {
  const f = fileSettings()
  switch (key) {
    case 'theme.light':
    case 'theme.dark':
      return host.themeChoice()[key.slice(6) as 'light' | 'dark']
    case 'startup.mode':
      return f.startup.mode
    case 'startup.folder':
      return f.startup.folder ?? ''
    case 'recordRecent':
      return f.recordRecent
    case 'sidebar.filter.showHidden':
      return f.sidebar.filter.showHidden
    case 'sidebar.filter.glob':
      return f.sidebar.filter.glob
    case 'sidebar.outlineFlat':
      return f.sidebar.outlineFlat
    case 'conf.autoHideMenuBar':
      return conf().autoHideMenuBar
  }
}

function setExternal(key: ExternalKey, v: unknown) {
  const f = fileSettings()
  switch (key) {
    case 'theme.light':
    case 'theme.dark':
      if (typeof v === 'string' && host.themeNames().includes(v)) host.chooseTheme(key.slice(6) as 'light' | 'dark', v)
      return
    case 'startup.mode':
      if (['new', 'lastFolder', 'lastSession', 'folder'].includes(v as string)) updateFileSettings({ startup: { ...f.startup, mode: v as never } })
      return
    case 'startup.folder':
      if (typeof v === 'string') updateFileSettings({ startup: { ...f.startup, folder: v || null } })
      return
    case 'recordRecent':
      if (typeof v === 'boolean') updateFileSettings({ recordRecent: v })
      return
    case 'sidebar.filter.showHidden':
      if (typeof v === 'boolean') updateFileSettings({ sidebar: { ...f.sidebar, filter: { ...f.sidebar.filter, showHidden: v } } })
      return
    case 'sidebar.filter.glob':
      if (typeof v === 'string') updateFileSettings({ sidebar: { ...f.sidebar, filter: { ...f.sidebar.filter, glob: v } } })
      return
    case 'sidebar.outlineFlat':
      if (typeof v === 'boolean') updateFileSettings({ sidebar: { ...f.sidebar, outlineFlat: v } })
      return
    case 'conf.autoHideMenuBar':
      // the file watcher (modes.ts) applies it to the open windows
      if (typeof v === 'boolean') setConf('autoHideMenuBar', v)
      return
  }
}

async function runAction(a: Action) {
  switch (a) {
    case 'conf.open':
      return openConf()
    case 'conf.reset':
      return resetConf()
    case 'notices.reset':
      return changed({ ...getPrefs(), hiddenNotices: [] })
    case 'export.open':
      return Menu.getApplicationMenu()?.getMenuItemById('export-settings')?.click()
    case 'themes.folder':
      return host.openThemeFolder()
    case 'image.testUploader':
      return testUploader()
    case 'recent.clear': {
      const r = fileSettings().recent
      return updateFileSettings({ recent: { files: clearRecent(r.files), folders: clearRecent(r.folders) } })
    }
  }
}

export function setupPrefs(h: PrefsHost) {
  host = h
  // sync once per window at preload time, so renderers can read prefs without waiting
  ipcMain.on('prefs:getSync', (e) => (e.returnValue = getPrefs()))
  ipcMain.handle('prefs:get', () => getPrefs())
  ipcMain.handle('prefs:set', (_e, path: string, value: unknown) => {
    setPref(path, value)
    return getPrefs()
  })
  ipcMain.handle('prefs:hideNotice', (_e, id: string) => hideNotice(id))
  ipcMain.handle('prefs:external', (_e, keys: ExternalKey[]) => ({
    values: Object.fromEntries(keys.map((k) => [k, externalValue(k)])),
    themes: host.themeNames(),
  }))
  ipcMain.handle('prefs:setExternal', (_e, key: ExternalKey, v: unknown) => {
    setExternal(key, v)
    return externalValue(key)
  })
  ipcMain.handle('prefs:action', (_e, a: Action) => runAction(a))
  ipcMain.handle('prefs:chooseFolder', async (e, current: string) => {
    const w = BrowserWindow.fromWebContents(e.sender) ?? undefined
    const opts = { defaultPath: current && existsSync(current) ? current : undefined, properties: ['openDirectory' as const] }
    const r = w ? await dialog.showOpenDialog(w, opts) : await dialog.showOpenDialog(opts)
    return r.canceled ? null : (r.filePaths[0] ?? null)
  })
}
