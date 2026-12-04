// Main process: windows, files (dialog and CLI argument), menu, themes.
import { app, BaseWindow, BrowserWindow, Menu, dialog, ipcMain, protocol, net, nativeTheme, shell, type MenuItemConstructorOptions } from 'electron'
import { writeFileSync, existsSync, statSync, rmSync, readFileSync } from 'node:fs'
import { join, resolve, basename, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import { readSettings, writeSettings, listThemes, themeUrls, installOwnThemes, type Mode, type ThemeDirs } from './themes'
import { setupFiles, fileMenuItems, viewMenuItems, startupPlan, setInitialFolder } from './files'
import { setupExport, exportMenuItems } from './export'
import { sheetFiles } from './export/css'
import { setupDiagram } from './diagram'
import { setupLinks } from './files/link-open'
import { getPrefs, onPrefsChanged, setupPrefs } from './prefs'
import { attachWindow, modeMenuItems, routeAccelerators, prefsMenuItems, searchMenuItems, setupModes, windowPreferences } from './modes'
import { conf } from './conf'
import { configDir } from './app-dirs'
import { settingsPath } from './files/settings'
import { applyKeyBindings } from '../prefs/conf'
import { followAssets, imageMenuItems, setupImages } from './images'
import { attachDoc, documentEditMenuItems, documentFileMenuItems, loadDoc, newMenuItems, reopenClosed, saveDialogOptions, setupDocuments, writeDoc } from './document'
import { cliEmpty, parseCli } from './document/cli'
import { language, menuLabel, setLanguage, t } from '../i18n'
import { attachChrome, editorFrameOptions, setTitleBar, setupChrome } from './window-chrome'
import { LICENSES_FILE, menuTemplate } from './menu-layout'
import { quitWhenAllClosed, windowTitle } from './desktop'

const arg = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3)

const SETTINGS_FILE = settingsPath()
const dirs: ThemeDirs = { user: join(configDir(), 'themes') }
const extraDir = arg('theme-dir')
if (extraDir) dirs.extra = resolve(extraDir)
// --theme=<name>: use this theme for the session, whatever the mode (screenshots)
const themeOverride = arg('theme') ?? process.env.BLATTWERK_THEME
// --color-mode=light|dark: ignore the system setting (tests, screenshots)
const forcedMode = arg('color-mode')

let settings = readSettings(SETTINGS_FILE)
// UI language for this session: a change in the preferences takes effect after a restart
setLanguage(getPrefs().general.language)
ipcMain.on('i18n:language', (e) => (e.returnValue = language()))
// conf.user.json "flags": Chromium switches, only before the app is ready
for (const [name, value] of conf().flags) app.commandLine.appendSwitch(name, value)
const mode = (): Mode => (nativeTheme.shouldUseDarkColors ? 'dark' : 'light')

protocol.registerSchemesAsPrivileged([{ scheme: 'theme', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } }])

interface Doc {
  path: string | null
  dirty: boolean
}
const docs = new Map<number, Doc>()

const isDir = (p: string) => existsSync(p) && statSync(p).isDirectory()

function title(win: BrowserWindow) {
  const d = docs.get(win.id)!
  const { name, title } = windowTitle(d.path, d.dirty, t('files.untitled'), process.platform)
  win.setTitle(title)
  setTitleBar(win, name, d.dirty)
}

function createWindow(path: string | null) {
  const win = new BrowserWindow({
    width: 1000,
    height: 1300,
    show: !process.env.BLATTWERK_HIDDEN,
    ...editorFrameOptions(),
    webPreferences: {
      preload: join(__dirname, '../preload/preload.cjs'),
      sandbox: true,
      contextIsolation: true,
      ...windowPreferences(),
    },
  })
  attachWindow(win)
  attachChrome(win)
  attachDoc(win)
  docs.set(win.id, { path, dirty: false })
  title(win)
  win.webContents.on('console-message', (e) => {
    if (process.env.BLATTWERK_LOG) console.log('[renderer]', e.message)
  })
  win.webContents.on('did-finish-load', () => {
    const d = docs.get(win.id)!
    sendTheme(win)
    win.webContents.send('doc:open', { path: d.path, content: loadDoc(win, d.path) })
  })
  win.on('close', (e) => {
    const d = docs.get(win.id)
    if (!d?.dirty) return
    const r = dialog.showMessageBoxSync(win, {
      type: 'question',
      buttons: [t('dialogs.button.save'), t('dialogs.button.dontSave'), t('dialogs.button.cancel')],
      defaultId: 0,
      cancelId: 2,
      message: t('dialogs.saveChanges', { name: d.path ? basename(d.path) : t('files.untitled') }),
      detail: t('dialogs.saveChanges.detail'),
    })
    if (r === 1) return
    e.preventDefault()
    // the renderer saves and asks to close again; a cancelled save dialog keeps the window
    if (r === 0) win.webContents.send('cmd', 'saveAndClose')
  })
  win.on('closed', () => docs.delete(win.id))
  if (process.env.BLATTWERK_DEV_URL) win.loadURL(process.env.BLATTWERK_DEV_URL)
  else win.loadFile(join(__dirname, '../renderer/index.html'))
  return win
}

async function openDialog(win?: BrowserWindow) {
  const r = await dialog.showOpenDialog({
    properties: ['openFile'],
    filters: [{ name: t('dialogs.filter.markdown'), extensions: ['md', 'markdown', 'mdown', 'txt'] }, { name: t('dialogs.filter.all'), extensions: ['*'] }],
  })
  if (r.canceled || !r.filePaths[0]) return
  const d = win ? docs.get(win.id) : undefined
  if (win && d && !d.path && !d.dirty) {
    d.path = r.filePaths[0]
    win.webContents.reload()
    title(win)
  } else createWindow(r.filePaths[0])
}

ipcMain.handle('doc:save', async (e, content: string, saveAs: boolean) => {
  const win = BrowserWindow.fromWebContents(e.sender)!
  const d = docs.get(win.id)!
  const before = d.path
  let path = d.path
  if (!path || saveAs) {
    const r = await dialog.showSaveDialog(win, saveDialogOptions(path))
    if (r.canceled || !r.filePath) return null
    path = r.filePath
  }
  writeDoc(win, path, content, path !== d.path)
  d.path = path
  d.dirty = false
  title(win)
  if (before && before !== path) followAssets(win, before, path, 'copy')
  return path
})

ipcMain.on('win:close', (e) => BrowserWindow.fromWebContents(e.sender)?.close())

ipcMain.on('doc:dirty', (e, dirty: boolean) => {
  const win = BrowserWindow.fromWebContents(e.sender)
  if (!win) return
  docs.get(win.id)!.dirty = dirty
  title(win)
})

// screenshot support for scripts/shot.sh: tell the script when the page is ready
ipcMain.on('shot:ready', () => {
  const dir = process.env.BLATTWERK_SHOT_DIR
  if (!dir) return
  writeFileSync(join(dir, 'ready'), '')
  const t = setInterval(() => {
    if (!existsSync(join(dir, 'done'))) return
    clearInterval(t)
    rmSync(join(dir, 'ready'), { force: true })
    rmSync(join(dir, 'done'), { force: true })
    app.quit()
  }, 200)
})

function currentTheme() {
  const themes = listThemes(dirs)
  const want = themeOverride ?? settings.theme[getPrefs().appearance.separateDarkTheme ? mode() : 'light']
  return themes.find((t) => t.name === want) ?? themes.find((t) => t.name === 'blattwerk') ?? themes[0]
}

function sendTheme(win: BrowserWindow) {
  const t = currentTheme()
  win.webContents.send('theme:apply', { name: t?.name ?? null, dark: mode() === 'dark', ...themeUrls(dirs, t) })
}

function chooseTheme(m: Mode, name: string) {
  settings = { ...settings, theme: { ...settings.theme, [m]: name } }
  writeSettings(SETTINGS_FILE, settings)
  buildMenu()
  BrowserWindow.getAllWindows().forEach(sendTheme)
}

function themeMenu(): MenuItemConstructorOptions[] {
  const themes = listThemes(dirs)
  const group = (m: Mode, label: { label: string; labelEn: string }): MenuItemConstructorOptions[] => [
    { ...label, enabled: false },
    ...themes.map((t) => ({
      id: `theme-${m}-${t.name}`,
      label: t.label,
      type: 'radio' as const,
      checked: settings.theme[m] === t.name,
      click: () => chooseTheme(m, t.name),
    })),
  ]
  return [
    ...group('light', menuLabel('menu.themes.light')),
    { type: 'separator' },
    ...group('dark', menuLabel('menu.themes.dark')),
    { type: 'separator' },
    { ...menuLabel('menu.themes.openFolder'), click: () => shell.openPath(dirs.user) },
    { ...menuLabel('menu.themes.reload'), click: () => (buildMenu(), BrowserWindow.getAllWindows().forEach(sendTheme)) },
  ]
}

const send = (cmd: string) => (_item: unknown, win?: BaseWindow) =>
  ((win as BrowserWindow | undefined) ?? BrowserWindow.getFocusedWindow())?.webContents.send('cmd', cmd)
// shortcuts the editor itself handles are shown in the menu but not registered there
const shown = (accelerator: string) => ({ accelerator, registerAccelerator: false })

/** Paragraph menu and blocks (the editor handles the shortcuts itself). */
function blockMenuItems(): MenuItemConstructorOptions[] {
  return [
    { type: 'separator' },
    {
      ...menuLabel('menu.paragraph.table'),
      submenu: [
        { ...menuLabel('menu.paragraph.table.insert'), ...shown('CmdOrCtrl+T'), click: send('table') },
        { type: 'separator' },
        { ...menuLabel('menu.paragraph.table.rowAbove'), click: send('table:rowAbove') },
        { ...menuLabel('menu.paragraph.table.rowBelow'), ...shown('CmdOrCtrl+Enter'), click: send('table:rowBelow') },
        { ...menuLabel('menu.paragraph.table.colLeft'), click: send('table:colLeft') },
        { ...menuLabel('menu.paragraph.table.colRight'), click: send('table:colRight') },
        { type: 'separator' },
        { ...menuLabel('menu.paragraph.table.rowUp'), ...shown('Alt+Up'), click: send('table:rowUp') },
        { ...menuLabel('menu.paragraph.table.rowDown'), ...shown('Alt+Down'), click: send('table:rowDown') },
        { ...menuLabel('menu.paragraph.table.colLeftMove'), ...shown('Alt+Left'), click: send('table:colLeftMove') },
        { ...menuLabel('menu.paragraph.table.colRightMove'), ...shown('Alt+Right'), click: send('table:colRightMove') },
        { type: 'separator' },
        { ...menuLabel('menu.paragraph.table.alignLeft'), click: send('table:alignLeft') },
        { ...menuLabel('menu.paragraph.table.alignCenter'), click: send('table:alignCenter') },
        { ...menuLabel('menu.paragraph.table.alignRight'), click: send('table:alignRight') },
        { type: 'separator' },
        { ...menuLabel('menu.paragraph.table.deleteRow'), ...shown('CmdOrCtrl+Shift+Backspace'), click: send('table:deleteRow') },
        { ...menuLabel('menu.paragraph.table.deleteCol'), click: send('table:deleteCol') },
        { ...menuLabel('menu.paragraph.table.delete'), click: send('table:delete') },
      ],
    },
    {
      ...menuLabel('menu.paragraph.alert'),
      submenu: [
        { ...menuLabel('menu.paragraph.alert.note'), click: send('alert:note') },
        { ...menuLabel('menu.paragraph.alert.tip'), click: send('alert:tip') },
        { ...menuLabel('menu.paragraph.alert.important'), click: send('alert:important') },
        { ...menuLabel('menu.paragraph.alert.warning'), click: send('alert:warning') },
        { ...menuLabel('menu.paragraph.alert.caution'), click: send('alert:caution') },
        { type: 'separator' },
        { ...menuLabel('menu.paragraph.alert.none'), click: send('alert:none') },
      ],
    },
    { ...menuLabel('menu.paragraph.htmlBlock'), click: send('htmlBlock') },
    { ...menuLabel('menu.paragraph.toc'), click: send('toc') },
    { ...menuLabel('menu.paragraph.meta'), click: send('meta') },
    { type: 'separator' },
    { ...menuLabel('menu.paragraph.paragraphBefore'), click: send('paragraphBefore') },
    { ...menuLabel('menu.paragraph.paragraphAfter'), click: send('paragraphAfter') },
    { ...menuLabel('menu.paragraph.selectBlock'), click: send('selectBlock') },
    { ...menuLabel('menu.paragraph.deleteBlock'), click: send('deleteBlock') },
  ]
}

/** THIRD_PARTY_LICENSES: next to the program's resources, in a checkout at the top. */
const licensesFile = () => (app.isPackaged ? join(process.resourcesPath, LICENSES_FILE) : join(__dirname, '../..', LICENSES_FILE))
// unpackaged (development, tests), Electron reports its own version
const version = () => (app.isPackaged ? app.getVersion() : (JSON.parse(readFileSync(join(__dirname, '../../package.json'), 'utf8')) as { version: string }).version)
const aboutDetail = () => t('dialogs.about.detail', { version: version(), file: LICENSES_FILE })

async function showAbout() {
  const win = BrowserWindow.getFocusedWindow()
  const opts = {
    type: 'info' as const,
    title: t('menu.help.about'),
    message: 'blattwerk',
    detail: aboutDetail(),
    buttons: [t('dialogs.button.close'), t('dialogs.button.showLicenses')],
    defaultId: 0,
    cancelId: 0,
  }
  const r = win ? await dialog.showMessageBox(win, opts) : await dialog.showMessageBox(opts)
  if (r.response === 1) await shell.openPath(licensesFile())
}

function buildMenu() {
  const template = menuTemplate(process.platform, {
    appName: 'blattwerk',
    file: [
      ...newMenuItems(),
      { ...menuLabel('menu.file.open'), accelerator: 'CmdOrCtrl+O', click: () => openDialog(BrowserWindow.getFocusedWindow() ?? undefined) },
      ...fileMenuItems(),
      { type: 'separator' },
      { id: 'file-save', ...menuLabel('menu.file.save'), accelerator: 'CmdOrCtrl+S', click: send('save') },
      { ...menuLabel('menu.file.saveAs'), accelerator: 'CmdOrCtrl+Shift+S', click: send('saveAs') },
      ...documentFileMenuItems(),
      { type: 'separator' },
      ...exportMenuItems(),
      { type: 'separator' },
      ...prefsMenuItems(),
      { type: 'separator' },
      { ...menuLabel('menu.file.close'), accelerator: 'CmdOrCtrl+W', role: 'close' },
    ],
    edit: [
      { ...menuLabel('menu.edit.undo'), ...shown('CmdOrCtrl+Z'), click: send('undo') },
      { ...menuLabel('menu.edit.redo'), ...shown('CmdOrCtrl+Shift+Z'), click: send('redo') },
      { type: 'separator' },
      { ...menuLabel('menu.edit.cut'), role: 'cut' },
      { ...menuLabel('menu.edit.copy'), role: 'copy' },
      { ...menuLabel('menu.edit.paste'), role: 'paste' },
      { ...menuLabel('menu.edit.selectAll'), role: 'selectAll' },
      ...documentEditMenuItems(),
      ...searchMenuItems(),
    ],
    paragraph: [
      ...[1, 2, 3, 4, 5, 6].map((n) => ({ ...menuLabel('menu.paragraph.heading', { n }), ...shown(`CmdOrCtrl+${n}`), click: send(`heading:${n}`) })),
      { type: 'separator' as const },
      { ...menuLabel('menu.paragraph.paragraph'), ...shown('CmdOrCtrl+0'), click: send('heading:0') },
      ...blockMenuItems(),
    ],
    format: [
      { ...menuLabel('menu.format.bold'), ...shown('CmdOrCtrl+B'), click: send('strong') },
      { ...menuLabel('menu.format.italic'), ...shown('CmdOrCtrl+I'), click: send('em') },
      { type: 'separator' },
      ...imageMenuItems(),
    ],
    themes: themeMenu(),
    view: [
      ...viewMenuItems(),
      { type: 'separator' },
      ...modeMenuItems(),
      { type: 'separator' },
      { ...menuLabel('menu.view.devTools'), accelerator: 'Shift+F12', role: 'toggleDevTools' },
    ],
    about: () => void showAbout(),
    openUrl: (url) => void shell.openExternal(url),
  })
  const unknown = applyKeyBindings(template, conf().keyBinding)
  if (unknown.length) console.error('conf.user.json keyBinding: no menu item for', unknown.join(', '))
  routeAccelerators(template)
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

app.whenReady().then(() => {
  // macOS: blattwerk › About blattwerk (the system's panel)
  if (process.platform === 'darwin') app.setAboutPanelOptions({ applicationName: 'blattwerk', applicationVersion: version(), version: '', credits: aboutDetail() })
  if (forcedMode === 'dark') nativeTheme.themeSource = 'dark'
  else if (forcedMode === 'light') nativeTheme.themeSource = 'light'
  // theme://user/<file> and theme://extra/<file>; relative @import and url() resolve inside the folder
  protocol.handle('theme', async (req) => {
    const url = new URL(req.url)
    const base = dirs[url.hostname as keyof ThemeDirs]
    if (!base) return new Response('not found', { status: 404 })
    const file = resolve(base, decodeURIComponent(url.pathname).replace(/^\/+/, ''))
    if (!file.startsWith(resolve(base) + sep)) return new Response('forbidden', { status: 403 })
    if (!existsSync(file)) return new Response('not found', { status: 404 })
    const res = await net.fetch(pathToFileURL(file).href)
    const headers = new Headers(res.headers)
    headers.set('Access-Control-Allow-Origin', '*')
    if (file.endsWith('.css')) headers.set('Content-Type', 'text/css')
    return new Response(res.body, { status: res.status, headers })
  })
  try {
    installOwnThemes(join(__dirname, '../../themes'), dirs.user)
  } catch (err) {
    console.error('Could not install the themes:', err)
  }
  nativeTheme.on('updated', () => {
    buildMenu()
    BrowserWindow.getAllWindows().forEach(sendTheme)
  })
  setupFiles({
    createWindow,
    setDocPath(win, path) {
      const d = docs.get(win.id)!
      // renamed or moved (the old file is gone): its ${filename}.assets folder goes along
      if (d.path && d.path !== path && !existsSync(d.path)) followAssets(win, d.path, path, 'move')
      d.path = path
      d.dirty = false
      title(win)
    },
    rebuildMenu: buildMenu,
  })
  setupDiagram((win) => docs.get(win.id)?.path ?? null)
  setupImages({ docPath: (win) => docs.get(win.id)?.path ?? null })
  setupPrefs({
    themeNames: () => listThemes(dirs).map((t) => t.name),
    themeChoice: () => settings.theme,
    chooseTheme,
    openThemeFolder: () => shell.openPath(dirs.user),
  })
  setupDocuments({
    doc: (win) => docs.get(win.id),
    setDocPath(win, path) {
      const d = docs.get(win.id)
      if (!d) return
      d.path = path
      title(win)
    },
    setDirty(win, dirty) {
      const d = docs.get(win.id)
      if (!d) return
      d.dirty = dirty
      title(win)
    },
    createWindow,
    rebuildMenu: buildMenu,
  })
  setupModes({ rebuildMenu: buildMenu })
  setupChrome()
  setupLinks((win) => docs.get(win.id)?.path ?? null)
  onPrefsChanged((p, old) => {
    if (p.appearance.separateDarkTheme !== old.appearance.separateDarkTheme) BrowserWindow.getAllWindows().forEach(sendTheme)
  })
  setupExport({
    docPath: (win) => docs.get(win.id)?.path ?? null,
    // export theme: the chosen one, else the current; PDF in dark mode takes the light theme
    sheets(name, print) {
      const themes = listThemes(dirs)
      let t = name ? themes.find((x) => x.name === name) : currentTheme()
      if (!name && print && mode() === 'dark' && !themeOverride) t = themes.find((x) => x.name === settings.theme.light) ?? t
      return sheetFiles(join(__dirname, '../../src/renderer/base.css'), dirs, t)
    },
    themeNames: () => listThemes(dirs).map((t) => t.name),
    openFile: (path) => createWindow(path),
    rebuildMenu: buildMenu,
  })
  buildMenu()
  ready = true
  // files the system handed over before now (macOS: opened from the Finder) count as arguments
  openFromCli([...process.argv.slice(app.isPackaged ? 1 : 2), ...handedOver.splice(0)], process.cwd(), true)
})

/** Command line of this or a second start. */
function openFromCli(args: string[], cwd: string, first: boolean) {
  const cli = parseCli(args, cwd, isDir)
  // no arguments: the startup option decides (new file, last folder, last files and folder, own folder)
  const plan = first && cliEmpty(cli) ? startupPlan() : null
  const opened = (plan?.files ?? cli.files).map((f) => createWindow(f))
  if (plan?.folder) setInitialFolder(opened[0] ?? createWindow(null), plan.folder)
  for (const d of cli.folders) setInitialFolder(createWindow(null), d)
  if (cli.reopen) reopenClosed()
  if (cli.newWindow || !BrowserWindow.getAllWindows().length || (!first && cliEmpty(cli))) createWindow(null)
}

// one instance per config folder: a second `blattwerk file.md` opens in the running one
// (not for screenshots and development runs: they must never hand a file to a visible instance)
const single = !process.env.BLATTWERK_SHOT_DIR && !process.env.BLATTWERK_DEV_URL
if (single && !app.requestSingleInstanceLock()) app.exit(0)
else app.on('second-instance', (_e, argv, cwd) => app.whenReady().then(() => openFromCli(argv.slice(app.isPackaged ? 1 : 2), cwd, false)))

// macOS: files opened from the Finder or dropped on the Dock icon, also before the app is ready
let ready = false
const handedOver: string[] = []
app.on('open-file', (e, path) => {
  e.preventDefault()
  if (ready) openFromCli([path], process.cwd(), false)
  else handedOver.push(path)
})

// macOS: a click on the Dock icon with no editor window open opens one
app.on('activate', () => {
  if (ready && !docs.size) createWindow(null)
})

app.on('window-all-closed', () => {
  if (quitWhenAllClosed(process.platform)) app.quit()
})
