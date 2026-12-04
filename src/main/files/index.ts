// Main-process side of the sidebar: opened folder per window, watching, file actions, search,
// recent items, startup options. main.ts wires it in with setupFiles() and the menu helpers.

import { BrowserWindow, clipboard, dialog, ipcMain, shell, type MenuItemConstructorOptions } from 'electron'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { basename } from 'node:path'
import { watch, type FSWatcher } from 'chokidar'
import { listFolder } from './folder'
import { makeFilter } from './filter'
import { FileActions, homeTrashDir } from './actions'
import { searchFolder } from './search'
import { addRecent, clearRecent, loadSettings, orderRecent, saveSettings, type FileSettings, type SidebarSettings } from './settings'
import type { FileAction, FolderListing, QuickOpenSource, SearchOptions, StartupMode } from './types'
import { loadDoc } from '../document'
import { getPrefs } from '../prefs'
import { menuLabel, t, type Key } from '../../i18n'

interface WinState {
  root: string | null
  watcher: FSWatcher | null
  listing: FolderListing | null
  timer: NodeJS.Timeout | null
  file: string | null
}

export interface FilesHost {
  /** open a file (or nothing) in a new window */
  createWindow(path: string | null): BrowserWindow
  /** the window now shows this file (no reload, the renderer already has the content) */
  setDocPath(win: BrowserWindow, path: string): void
  /** menu must be rebuilt (recent items changed) */
  rebuildMenu(): void
}

const wins = new Map<number, WinState>()
const pendingFolder = new Map<number, string>()
const actions = new FileActions({ trash: (p) => shell.trashItem(p), trashDir: () => homeTrashDir() })
let settings: FileSettings = loadSettings()
let host: FilesHost

const state = (id: number): WinState => {
  let s = wins.get(id)
  if (!s) wins.set(id, (s = { root: null, watcher: null, listing: null, timer: null, file: null }))
  return s
}

const isDir = (p: string) => {
  try {
    return statSync(p).isDirectory()
  } catch {
    return false
  }
}

function recordRecent(kind: 'files' | 'folders', path: string) {
  if (!settings.recordRecent) return
  settings.recent[kind] = addRecent(settings.recent[kind], path)
  saveSettings({ recent: settings.recent })
  host?.rebuildMenu()
  for (const w of BrowserWindow.getAllWindows()) w.webContents.send('files:recent', settings.recent)
}

function saveSession() {
  const windows = [...wins.values()].filter((w) => w.file || w.root).map((w) => ({ file: w.file, folder: w.root }))
  settings.session = { windows }
  saveSettings({ session: settings.session })
}

async function relist(win: BrowserWindow) {
  const s = state(win.id)
  if (!s.root) return
  s.listing = await listFolder(s.root, settings.sidebar.filter)
  if (!win.isDestroyed()) win.webContents.send('files:changed', s.listing)
}

async function setFolder(win: BrowserWindow, root: string | null): Promise<FolderListing | null> {
  const s = state(win.id)
  await s.watcher?.close()
  s.watcher = null
  s.root = root
  s.listing = null
  if (!root) {
    saveSession()
    return null
  }
  if (!isDir(root)) throw new Error(t('errors.cannotOpenFolder', { path: root }))
  s.listing = await listFolder(root, settings.sidebar.filter)
  const keep = makeFilter({ ...settings.sidebar.filter, allFiles: true })
  s.watcher = watch(root, {
    ignoreInitial: true,
    ignored: (p) => {
      if (p === root) return false
      const rel = p.slice(root.length + 1)
      return !keep(rel, false) && !keep(rel, true)
    },
  })
  s.watcher.on('all', () => {
    if (s.timer) clearTimeout(s.timer)
    s.timer = setTimeout(() => relist(win), 80)
  })
  s.watcher.on('error', () => {})
  recordRecent('folders', root)
  saveSession()
  return s.listing
}

/** Files under a folder for Open Quickly (markdown only, capped). */
async function quickFiles(root: string): Promise<string[]> {
  const l = await listFolder(root, { ...settings.sidebar.filter, allFiles: false })
  return l.entries.filter((e) => !e.isDir).map((e) => e.path)
}

/** Window to receive a menu command: the focused one, or the only one. */
const target = () => BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0]
const sidebarCmd = (cmd: string) => () => target()?.webContents.send('sidebar:cmd', cmd)

export async function openFolderDialog(win?: BrowserWindow) {
  const w = win ?? target()
  const r = await dialog.showOpenDialog(w, { properties: ['openDirectory'] })
  if (r.canceled || !r.filePaths[0]) return
  if (w) w.webContents.send('sidebar:cmd', 'folder:' + r.filePaths[0])
  else pendingFolder.set(host.createWindow(null).id, r.filePaths[0])
}

/** Remember a folder for a window that is still loading; the sidebar picks it up on init. */
export function setInitialFolder(win: BrowserWindow, folder: string) {
  pendingFolder.set(win.id, folder)
}

/** What to open when blattwerk starts without arguments. */
export function startupPlan(): { files: string[]; folder: string | null } {
  const s = settings
  const lastFolder = s.session.windows.find((w) => w.folder)?.folder ?? orderRecent(s.recent.folders)[0]?.path ?? null
  const ok = (p: string | null) => (p && existsSync(p) ? p : null)
  switch (s.startup.mode) {
    case 'lastFolder':
      return { files: [], folder: ok(lastFolder) }
    case 'lastSession':
      return { files: s.session.windows.map((w) => w.file).filter((f): f is string => !!ok(f)), folder: ok(lastFolder) }
    case 'folder':
      return { files: [], folder: ok(s.startup.folder) }
    default:
      return { files: [], folder: null }
  }
}

export function fileMenuItems(): MenuItemConstructorOptions[] {
  const recentFiles = orderRecent(settings.recent.files).slice(0, 12)
  const recentFolders = orderRecent(settings.recent.folders).slice(0, 8)
  const openRecent = (p: string, folder: boolean) => () => {
    const w = target()
    if (w) w.webContents.send('sidebar:cmd', (folder ? 'folder:' : 'open:') + p)
    else if (folder) pendingFolder.set(host.createWindow(null).id, p)
    else host.createWindow(p)
  }
  const startup = (mode: StartupMode, key: Key): MenuItemConstructorOptions => ({
    ...menuLabel(key),
    type: 'radio',
    checked: settings.startup.mode === mode,
    click: () => {
      settings.startup.mode = mode
      saveSettings({ startup: settings.startup })
    },
  })
  return [
    { ...menuLabel('menu.file.openFolder'), click: () => openFolderDialog() },
    { ...menuLabel('menu.file.quickOpen'), accelerator: 'CmdOrCtrl+P', click: sidebarCmd('quickOpen') },
    {
      ...menuLabel('menu.file.recent'),
      submenu: [
        ...recentFiles.map((r) => ({ label: (r.pinned ? '📌 ' : '') + basename(r.path), sublabel: r.path, click: openRecent(r.path, false) })),
        ...(recentFolders.length ? [{ type: 'separator' as const }] : []),
        ...recentFolders.map((r) => ({ label: (r.pinned ? '📌 ' : '') + r.path, click: openRecent(r.path, true) })),
        { type: 'separator' },
        { ...menuLabel('menu.file.recent.show'), click: sidebarCmd('recent') },
        {
          ...menuLabel('menu.file.recent.clear'),
          enabled: settings.recent.files.length + settings.recent.folders.length > 0,
          click: () => {
            settings.recent = { files: clearRecent(settings.recent.files), folders: clearRecent(settings.recent.folders) }
            saveSettings({ recent: settings.recent })
            host.rebuildMenu()
            for (const w of BrowserWindow.getAllWindows()) w.webContents.send('files:recent', settings.recent)
          },
        },
      ],
    },
    {
      ...menuLabel('menu.file.startup'),
      submenu: [
        startup('new', 'menu.file.startup.new'),
        startup('lastFolder', 'menu.file.startup.lastFolder'),
        startup('lastSession', 'menu.file.startup.lastSession'),
        startup('folder', 'menu.file.startup.folder'),
        { type: 'separator' },
        {
          ...(settings.startup.folder
            ? menuLabel('menu.file.startup.chooseFolderNamed', { name: basename(settings.startup.folder) })
            : menuLabel('menu.file.startup.chooseFolder')),
          click: async () => {
            const r = await dialog.showOpenDialog({ properties: ['openDirectory'] })
            if (r.canceled || !r.filePaths[0]) return
            settings.startup = { mode: 'folder', folder: r.filePaths[0] }
            saveSettings({ startup: settings.startup })
            host.rebuildMenu()
          },
        },
      ],
    },
  ]
}

export function viewMenuItems(): MenuItemConstructorOptions[] {
  return [
    { ...menuLabel('menu.view.sidebar'), accelerator: 'CmdOrCtrl+Shift+L', click: sidebarCmd('toggle') },
    { ...menuLabel('menu.view.outline'), accelerator: 'CmdOrCtrl+Shift+1', click: sidebarCmd('view:outline') },
    { ...menuLabel('menu.view.fileList'), accelerator: 'CmdOrCtrl+Shift+2', click: sidebarCmd('view:list') },
    { ...menuLabel('menu.view.fileTree'), accelerator: 'CmdOrCtrl+Shift+3', click: sidebarCmd('view:tree') },
    { ...menuLabel('menu.view.searchFiles'), accelerator: 'CmdOrCtrl+Shift+F', click: sidebarCmd('search') },
  ]
}

/** For the preferences window: current file settings and a change that this module keeps in memory too. */
export const fileSettings = (): FileSettings => settings
export function updateFileSettings(part: Partial<FileSettings>) {
  settings = { ...settings, ...part }
  saveSettings(part)
  host?.rebuildMenu()
  if (part.recent) for (const w of BrowserWindow.getAllWindows()) w.webContents.send('files:recent', settings.recent)
}

export function setupFiles(h: FilesHost) {
  host = h
  const winOf = (e: Electron.IpcMainInvokeEvent) => BrowserWindow.fromWebContents(e.sender)!

  ipcMain.handle('files:init', (e) => {
    const win = winOf(e)
    const id = win.id
    if (!wins.has(id)) win.once('closed', () => {
      const s = wins.get(id)
      s?.watcher?.close()
      // the last window keeps its entry so "last files and folders" survives quitting
      if (wins.size > 1) {
        wins.delete(id)
        saveSession()
      }
    })
    state(win.id)
    const folder = pendingFolder.get(win.id) ?? null
    pendingFolder.delete(win.id)
    // BLATTWERK_SIDEBAR_SCRIPT: commands for screenshots and scripted checks, separated by ";"
    const script = (process.env.BLATTWERK_SIDEBAR_SCRIPT ?? '').split(';').filter(Boolean)
    // outlineOnStart: show the outline when a window opens
    return { folder, sidebar: settings.sidebar, recent: settings.recent, script, outlineOnStart: getPrefs().files.outlineOnStart }
  })
  ipcMain.handle('files:setFolder', async (e, root: string | null) => {
    try {
      return { ok: true, listing: await setFolder(winOf(e), root) }
    } catch (err) {
      return { ok: false, error: (err as Error).message }
    }
  })
  ipcMain.handle('files:relist', async (e) => {
    await relist(winOf(e))
    return state(winOf(e).id).listing
  })
  ipcMain.handle('files:saveSidebar', async (e, part: Partial<SidebarSettings>) => {
    const filterChanged = part.filter && JSON.stringify(part.filter) !== JSON.stringify(settings.sidebar.filter)
    settings.sidebar = { ...settings.sidebar, ...part }
    saveSettings({ sidebar: settings.sidebar })
    if (filterChanged) {
      const s = state(winOf(e).id)
      if (s.root) await setFolder(winOf(e), s.root)
      return s.listing
    }
    return null
  })
  ipcMain.handle('files:read', (_e, path: string) => readFileSync(path, 'utf8'))
  ipcMain.handle('files:openDoc', (e, path: string) => {
    const win = winOf(e)
    const content = loadDoc(win, path)
    host.setDocPath(win, path)
    state(win.id).file = path
    recordRecent('files', path)
    saveSession()
    return content
  })
  ipcMain.on('files:docOpened', (e, path: string | null) => {
    const win = BrowserWindow.fromWebContents(e.sender)
    if (!win || !path) return
    state(win.id).file = path
    recordRecent('files', path)
    saveSession()
  })
  ipcMain.on('files:docMoved', (e, path: string) => {
    const win = BrowserWindow.fromWebContents(e.sender)
    if (!win) return
    host.setDocPath(win, path)
    state(win.id).file = path
    saveSession()
  })
  ipcMain.handle('files:askUnsaved', async (e, name: string) => {
    if (getPrefs().files.saveOnSwitch) return 'save'
    const r = await dialog.showMessageBox(winOf(e), {
      type: 'question',
      buttons: [t('dialogs.button.save'), t('dialogs.button.discard'), t('dialogs.button.cancel')],
      defaultId: 0,
      cancelId: 2,
      message: t('dialogs.saveChanges', { name }),
    })
    return (['save', 'discard', 'cancel'] as const)[r.response]
  })
  ipcMain.handle('files:action', (_e, a: FileAction) => actions.run(a))
  ipcMain.handle('files:undo', () => actions.undo())
  ipcMain.handle('files:undoLabel', () => actions.undoLabel)
  ipcMain.on('files:copyPath', (_e, p: string) => clipboard.writeText(p))
  ipcMain.on('files:showInFolder', (_e, p: string) => shell.showItemInFolder(p))
  ipcMain.on('files:openWindow', (_e, p: string) => host.createWindow(p))
  ipcMain.on('files:openFolderDialog', (e) => openFolderDialog(BrowserWindow.fromWebContents(e.sender) ?? undefined))
  ipcMain.handle('files:search', (e, o: SearchOptions) => {
    const root = state(winOf(e).id).root
    if (!root) return { files: [], total: 0, truncated: false, error: t('errors.noFolderOpen') }
    return searchFolder(root, o, settings.sidebar.filter)
  })
  ipcMain.handle('files:quickSource', async (e): Promise<QuickOpenSource> => {
    const s = state(winOf(e).id)
    const inFolder = s.listing ? s.listing.entries.filter((x) => !x.isDir).map((x) => x.path) : []
    const folders = orderRecent(settings.recent.folders).map((r) => r.path).filter((p) => p !== s.root && existsSync(p)).slice(0, 5)
    const inRecentFolders = (await Promise.all(folders.map(quickFiles))).flat()
    return {
      root: s.root,
      inFolder,
      inRecentFolders,
      recentFiles: orderRecent(settings.recent.files).map((r) => r.path).filter((p) => existsSync(p)),
      recentFolders: folders,
    }
  })
  ipcMain.handle('files:recentOp', (_e, op: { kind: 'pin' | 'remove' | 'clear'; list?: 'files' | 'folders'; path?: string }) => {
    const r = settings.recent
    if (op.kind === 'clear') settings.recent = { files: clearRecent(r.files), folders: clearRecent(r.folders) }
    else if (op.list && op.path) {
      const l = r[op.list]
      r[op.list] = op.kind === 'remove' ? l.filter((x) => x.path !== op.path) : l.map((x) => (x.path === op.path ? { ...x, pinned: !x.pinned } : x))
    }
    saveSettings({ recent: settings.recent })
    host.rebuildMenu()
    return settings.recent
  })
}
