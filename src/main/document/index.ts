// Documents in the main process: reading and writing documents with their
// encoding and line endings, drafts, autosave tick, external changes, reopen closed file,
// duplicate / rename / move / revert / reload, spell checking, clipboard writes, command line.
// main.ts keeps the window list and calls in here (setupDocuments, attachDoc, loadDoc, writeDoc, menus).

import { BrowserWindow, clipboard, ClipboardItem, dialog, ipcMain, shell, type MenuItemConstructorOptions } from 'electron'
import { copyFileSync, existsSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { basename, dirname, extname, join } from 'node:path'
import { watch, type FSWatcher } from 'chokidar'
import { getPrefs, readKey, saveKey, setPref } from '../prefs'
import { conf } from '../conf'
import { configDir } from '../app-dirs'
import { freeName } from '../files/actions'
import { DEFAULT_META, ENCODINGS, encodingLabel, decodeText, detectEncoding, encodeText, eolOf, textForSave, type DocMeta } from './encoding'
import { Drafts, draftName, type DraftInfo } from './drafts'
import { Spell, SPELL_LANGUAGES } from './spell'
import { menuLabel, t } from '../../i18n'

export interface DocumentHost {
  doc(win: BrowserWindow): { path: string | null; dirty: boolean } | undefined
  setDocPath(win: BrowserWindow, path: string | null): void
  setDirty(win: BrowserWindow, dirty: boolean): void
  createWindow(path: string | null): BrowserWindow
  rebuildMenu(): void
}

interface WindowDoc {
  meta: DocMeta
  /** draft file name in the drafts folder, once written */
  draft: string | null
  watcher: FSWatcher | null
  watched: string | null
  /** bytes last read or written: a change event with the same bytes is our own */
  known: Buffer | null
  asking: boolean
}

let host: DocumentHost
const wins = new Map<number, WindowDoc>()
export const drafts = new Drafts(join(configDir(), 'drafts'))
const spell = new Spell(join(configDir(), 'dictionary.txt'), {
  system: process.env.BLATTWERK_HUNSPELL_DIR ?? '/usr/share/hunspell',
  npm: join(__dirname, '../../node_modules'),
})

const state = (win: BrowserWindow): WindowDoc => {
  let s = wins.get(win.id)
  if (!s) wins.set(win.id, (s = { meta: { ...DEFAULT_META }, draft: null, watcher: null, watched: null, known: null, asking: false }))
  return s
}
const focused = () => BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows().find((w) => host.doc(w))
const editorWin = (w: unknown) => {
  const b = (w as BrowserWindow | undefined) ?? focused()
  return b && host.doc(b) ? b : undefined
}
const docName = (p: string | null) => (p ? basename(p) : t('files.untitled'))
const newMeta = (): DocMeta => ({ ...DEFAULT_META, eol: getPrefs().files.lineEnding === 'crlf' ? 'crlf' : null })

// ---- reading and writing ----

/** Content for a window that shows `path` (null: new document; missing file: empty, created on save). */
export function loadDoc(win: BrowserWindow, path: string | null, encoding?: string): string {
  const s = state(win)
  if (!path || !existsSync(path)) {
    s.meta = newMeta()
    s.known = null
    watchDoc(win, path)
    return ''
  }
  const buf = readFileSync(path)
  const found = detectEncoding(buf)
  s.meta = { encoding: encoding ?? found.encoding, bom: encoding ? encoding === found.encoding && found.bom : found.bom, eol: null }
  s.known = buf
  watchDoc(win, path)
  return decodeText(buf, s.meta)
}

/** Writes the editor's markdown in the document's encoding; returns the bytes written. */
export function writeDoc(win: BrowserWindow, path: string, content: string, isNew: boolean) {
  const s = state(win)
  if (isNew && !existsSync(path)) s.meta = { ...newMeta(), encoding: s.meta.encoding, bom: s.meta.bom }
  const buf = encodeText(textForSave(content, s.meta.eol, getPrefs().files.finalNewline), s.meta)
  writeFileSync(path, buf)
  s.known = buf
  watchDoc(win, path)
  removeDraft(win)
  return buf
}

/** Save dialog defaults for a document without a file. */
export function saveDialogOptions(path: string | null) {
  const ext = getPrefs().files.defaultExtension
  const exts = [...new Set([ext.replace(/^\./, ''), 'md', 'markdown', 'mdown', 'txt'])]
  return {
    defaultPath: path ?? `${t('files.untitled')}${ext}`,
    filters: [{ name: t('dialogs.filter.markdown'), extensions: exts }, { name: t('dialogs.filter.allFiles'), extensions: ['*'] }],
  }
}

// ---- external changes ----

function watchDoc(win: BrowserWindow, path: string | null) {
  const s = state(win)
  if (s.watched === path) return
  s.watcher?.close()
  s.watcher = null
  s.watched = path
  if (!path) return
  s.watcher = watch(path, { ignoreInitial: true, awaitWriteFinish: { stabilityThreshold: 120, pollInterval: 40 } })
  s.watcher.on('add', () => changedOnDisk(win))
  s.watcher.on('change', () => changedOnDisk(win))
  s.watcher.on('error', () => {})
}

async function changedOnDisk(win: BrowserWindow) {
  const s = state(win)
  const d = host.doc(win)
  if (win.isDestroyed() || !d?.path || s.asking || !existsSync(d.path)) return
  const buf = readFileSync(d.path)
  if (s.known && buf.equals(s.known)) return
  if (d.dirty) {
    s.asking = true
    const r = await dialog.showMessageBox(win, {
      type: 'question',
      buttons: [t('dialogs.button.reload'), t('dialogs.button.keepMine')],
      defaultId: 1,
      cancelId: 1,
      message: t('dialogs.changedOnDisk', { name: docName(d.path) }),
      detail: t('dialogs.changedOnDisk.detail'),
    })
    s.asking = false
    if (r.response !== 0) {
      s.known = readFileSync(d.path) // do not ask again for the same state
      return
    }
  }
  reload(win)
}

/** Reads the file again and shows it (changes are gone). */
function reload(win: BrowserWindow, encoding?: string) {
  const d = host.doc(win)
  if (!d?.path) return
  const content = loadDoc(win, d.path, encoding)
  host.setDirty(win, false)
  win.webContents.send('doc:open', { path: d.path, content })
}

async function confirmDiscard(win: BrowserWindow, what: string): Promise<boolean> {
  if (!host.doc(win)?.dirty) return true
  const r = await dialog.showMessageBox(win, {
    type: 'warning',
    buttons: [what, t('dialogs.button.cancel')],
    defaultId: 1,
    cancelId: 1,
    message: t('dialogs.discardChanges', { name: docName(host.doc(win)!.path) }),
  })
  return r.response === 0
}

// ---- drafts ----

function writeDraft(win: BrowserWindow, content: string | null) {
  const s = state(win)
  if (content === null || !getPrefs().general.recoverDrafts) return removeDraft(win)
  s.draft ??= draftName(new Date(), host.doc(win)?.path ?? null)
  drafts.write(s.draft, content)
}

function removeDraft(win: BrowserWindow) {
  const s = state(win)
  if (s.draft) drafts.remove(s.draft)
  s.draft = null
}

// ---- recently closed ----

const closedList = (): string[] => {
  const v = readKey('closedFiles')
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []
}
function rememberClosed(path: string) {
  saveKey('closedFiles', [path, ...closedList().filter((p) => p !== path)].slice(0, 20))
}

/** Opens the file closed last (current window if it is empty). Returns false when there is none. */
export function reopenClosed(win?: BrowserWindow): boolean {
  const list = closedList()
  const open = new Set(BrowserWindow.getAllWindows().map((w) => host.doc(w)?.path))
  const path = list.find((p) => existsSync(p) && !open.has(p))
  if (!path) return false
  saveKey('closedFiles', list.filter((p) => p !== path))
  const d = win ? host.doc(win) : undefined
  if (win && d && !d.path && !d.dirty) {
    host.setDocPath(win, path)
    win.webContents.send('doc:open', { path, content: loadDoc(win, path) })
  } else host.createWindow(path)
  return true
}

/** Called by main.ts for every editor window, before its own handlers. */
export function attachDoc(win: BrowserWindow) {
  const id = win.id
  win.on('focus', () => host.rebuildMenu())
  win.on('closed', () => {
    const s = wins.get(id)
    const d = host.doc(win)
    s?.watcher?.close()
    // closed with unsaved changes ("Don't Save"): the draft stays for recovery
    if (s?.draft && !d?.dirty) drafts.remove(s.draft)
    if (d?.path) rememberClosed(d.path)
    wins.delete(id)
  })
}

// ---- file commands ----

/** A new document; the current window takes it when it is empty and untitled. */
function newDoc() {
  const w = focused()
  const d = w ? host.doc(w) : undefined
  if (w && d && !d.path && !d.dirty) return w.focus()
  host.createWindow(null)
}

async function duplicate(win: BrowserWindow) {
  const d = host.doc(win)
  if (!d) return
  const content: string = await win.webContents.executeJavaScript('window.editor.markdown()')
  if (!d.path) {
    const w = host.createWindow(null)
    w.webContents.once('did-finish-load', () => setTimeout(() => w.webContents.send('doc:loadDirty', content), 50))
    return
  }
  const dir = dirname(d.path)
  const ext = extname(d.path)
  const copy = join(dir, freeName(dir, t('files.copyName', { name: basename(d.path, ext), ext })))
  if (!d.dirty) {
    copyFileSync(d.path, copy)
    host.createWindow(copy)
    return
  }
  const s = state(win)
  writeFileSync(copy, encodeText(textForSave(content, s.meta.eol, getPrefs().files.finalNewline), s.meta))
  const r = await dialog.showMessageBox(win, {
    type: 'question',
    buttons: [t('dialogs.button.switchToCopy'), t('dialogs.button.openCopy')],
    defaultId: 0,
    cancelId: 1,
    message: t('dialogs.duplicate.unsaved', { name: basename(copy) }),
    detail: t('dialogs.duplicate.detail'),
  })
  if (r.response === 0) {
    host.setDocPath(win, copy)
    state(win).known = readFileSync(copy)
    watchDoc(win, copy)
    removeDraft(win)
    win.webContents.send('doc:switchedTo', copy)
  } else host.createWindow(copy)
}

/** Moves the document (and a `<name>.assets` folder beside it) to `to`. */
function moveDoc(win: BrowserWindow, to: string): { ok: boolean; error?: string } {
  const d = host.doc(win)
  if (!d?.path) return { ok: false, error: t('errors.noFileYet') }
  const from = d.path
  if (to === from) return { ok: true }
  if (existsSync(to)) return { ok: false, error: t('errors.existsThere', { name: basename(to) }) }
  const assets = (p: string) => join(dirname(p), basename(p, extname(p)) + '.assets')
  const fromAssets = assets(from)
  const toAssets = assets(to)
  const withAssets = existsSync(fromAssets) && statSync(fromAssets).isDirectory()
  if (withAssets && existsSync(toAssets)) return { ok: false, error: t('errors.existsThere', { name: basename(toAssets) }) }
  renameSync(from, to)
  if (withAssets) renameSync(fromAssets, toAssets)
  host.setDocPath(win, to)
  watchDoc(win, to)
  win.webContents.send('doc:moved', { path: to, assets: withAssets ? [basename(fromAssets), basename(toAssets)] : null })
  return { ok: true }
}

async function moveTo(win: BrowserWindow) {
  const d = host.doc(win)
  if (!d?.path) return
  const r = await dialog.showOpenDialog(win, { title: t('dialogs.moveTo.title'), defaultPath: dirname(d.path), properties: ['openDirectory', 'createDirectory'] })
  if (r.canceled || !r.filePaths[0]) return
  const res = moveDoc(win, join(r.filePaths[0], basename(d.path)))
  if (!res.ok) dialog.showMessageBox(win, { type: 'error', message: t('dialogs.moveTo.failed'), detail: res.error })
}

async function reopenWithEncoding(win: BrowserWindow, enc: string) {
  const d = host.doc(win)
  if (!d?.path || !(await confirmDiscard(win, t('dialogs.button.reopen')))) return
  reload(win, enc)
  host.rebuildMenu()
}

function setEol(win: BrowserWindow, eol: 'lf' | 'crlf') {
  state(win).meta.eol = eol
  host.setDirty(win, true)
  host.rebuildMenu()
}

/** Plain text and HTML currently on the clipboard. */
async function readClipboard(): Promise<{ text: string; html: string }> {
  const out = { text: '', html: '' }
  for (const it of await clipboard.read()) {
    if (!out.text && it.types.includes('text/plain')) out.text = await ((await it.getType('text/plain')) as Blob).text()
    if (!out.html && it.types.includes('text/html')) out.html = await ((await it.getType('text/html')) as Blob).text()
  }
  return out
}

export function writeClipboard(data: { text?: string; html?: string }) {
  const rec: Record<string, string> = {}
  if (data.text !== undefined) rec['text/plain'] = data.text
  if (data.html) rec['text/html'] = data.html
  return clipboard.write([new ClipboardItem(rec)])
}

const send = (cmd: string) => (_i: unknown, w: unknown) => editorWin(w)?.webContents.send('cmd', cmd)
const onWin = (fn: (w: BrowserWindow) => unknown) => (_i: unknown, w: unknown) => {
  const b = editorWin(w)
  if (b) fn(b)
}

/** File: New, New Window. */
export function newMenuItems(): MenuItemConstructorOptions[] {
  return [
    { id: 'file-new', ...menuLabel('menu.file.new'), accelerator: 'CmdOrCtrl+N', click: () => newDoc() },
    { id: 'file-new-window', ...menuLabel('menu.file.newWindow'), accelerator: 'CmdOrCtrl+Shift+N', click: () => host.createWindow(null) },
  ]
}

/** File: entries after "Save As". */
export function documentFileMenuItems(): MenuItemConstructorOptions[] {
  const w = focused()
  const d = w ? host.doc(w) : undefined
  const s = w ? state(w) : null
  const hasFile = !!d?.path
  const eol = s?.meta.eol ?? (s?.known ? eolOf(s.known.toString('latin1')) : getPrefs().files.lineEnding)
  return [
    { id: 'file-reopen-closed', ...menuLabel('menu.file.reopenClosed'), accelerator: 'CmdOrCtrl+Shift+T', click: (_i, b) => reopenClosed(editorWin(b)) },
    { type: 'separator' },
    { id: 'file-duplicate', ...menuLabel('menu.file.duplicate'), click: onWin(duplicate) },
    { id: 'file-rename', ...menuLabel('menu.file.rename'), enabled: hasFile, click: send('doc:rename') },
    { id: 'file-move', ...menuLabel('menu.file.moveTo'), enabled: hasFile, click: onWin(moveTo) },
    { type: 'separator' },
    {
      id: 'file-revert', ...menuLabel('menu.file.revert'), enabled: hasFile,
      click: onWin(async (b) => (await confirmDiscard(b, t('dialogs.button.revert'))) && reload(b)),
    },
    { id: 'file-reload', ...menuLabel('menu.file.reload'), enabled: hasFile, click: onWin(async (b) => (await confirmDiscard(b, t('dialogs.button.reload'))) && reload(b)) },
    {
      ...menuLabel('menu.file.encoding'),
      submenu: [
        { ...menuLabel('menu.file.encoding.reopen'), enabled: false },
        ...ENCODINGS.map(([enc]): MenuItemConstructorOptions => ({
          id: `kodierung-${enc}`, label: encodingLabel(enc), type: 'radio', checked: s?.meta.encoding === enc, enabled: hasFile,
          click: onWin((b) => reopenWithEncoding(b, enc)),
        })),
      ],
    },
    {
      ...menuLabel('menu.file.lineEndings'),
      submenu: [
        { id: 'line-ending-lf', label: 'LF (Linux, macOS)', type: 'radio', checked: eol === 'lf', click: onWin((b) => setEol(b, 'lf')) },
        { id: 'line-ending-crlf', label: 'CRLF (Windows)', type: 'radio', checked: eol === 'crlf', click: onWin((b) => setEol(b, 'crlf')) },
        { type: 'separator' },
        {
          id: 'file-final-newline', ...menuLabel('menu.file.lineEndings.finalNewline'), type: 'checkbox', checked: getPrefs().files.finalNewline,
          click: () => setPref('files.finalNewline', !getPrefs().files.finalNewline),
        },
      ],
    },
  ]
}

/** Edit: copy as …, paste as plain text. */
export function documentEditMenuItems(): MenuItemConstructorOptions[] {
  return [
    { id: 'edit-paste-plain', ...menuLabel('menu.edit.pastePlain'), accelerator: 'CmdOrCtrl+Shift+V', click: onWin(async (b) => {
        const c = await readClipboard()
        b.webContents.send('doc:pastePlain', c.text || c.html)
      }) },
    {
      ...menuLabel('menu.edit.copyAs'),
      submenu: [
        { id: 'copy-markdown', label: 'Markdown', accelerator: 'CmdOrCtrl+Shift+C', click: send('doc:copy:markdown') },
        { id: 'copy-html-code', ...menuLabel('menu.edit.copyAs.htmlCode'), click: send('doc:copy:htmlCode') },
        { id: 'copy-plain-html', ...menuLabel('menu.edit.copyAs.plainHtml'), click: send('doc:copy:plainHtml') },
        { id: 'copy-plain-text', ...menuLabel('menu.edit.copyAs.text'), click: send('doc:copy:text') },
      ],
    },
  ]
}

/** Preferences window: list, open, delete drafts. */
export function draftList(): DraftInfo[] {
  return drafts.list()
}

export function setupDocuments(h: DocumentHost) {
  host = h
  const winOf = (e: Electron.IpcMainEvent | Electron.IpcMainInvokeEvent) => BrowserWindow.fromWebContents(e.sender)
  ipcMain.handle('doc:init', () => ({ autoSaveMinutes: conf().autoSaveTimer, languages: SPELL_LANGUAGES.map(({ id }) => ({ id, label: t(`files.dictionary.${id}`) })) }))
  ipcMain.on('doc:draft', (e, content: string | null) => {
    const w = winOf(e)
    if (w) writeDraft(w, content)
  })
  ipcMain.on('doc:autosave', (e) => {
    const w = winOf(e)
    if (w && host.doc(w)?.path && host.doc(w)?.dirty) w.webContents.send('cmd', 'doc:autosave')
  })
  ipcMain.handle('doc:rename', (e, name: string) => {
    const w = winOf(e)
    const d = w ? host.doc(w) : undefined
    if (!w || !d?.path) return { ok: false, error: t('errors.noFile') }
    if (!name || name.includes('/') || name === '.' || name === '..') return { ok: false, error: t('errors.invalidName') }
    if (!extname(name)) name += extname(d.path)
    return moveDoc(w, join(dirname(d.path), name))
  })
  ipcMain.handle('doc:clipboard', (_e, data: { text?: string; html?: string }) => writeClipboard(data))
  // drafts (preferences window)
  ipcMain.handle('doc:drafts', () => drafts.list())
  ipcMain.handle('doc:draftOpen', (_e, file: string) => {
    const content = drafts.read(file)
    drafts.remove(file)
    const w = host.createWindow(null)
    w.webContents.once('did-finish-load', () => setTimeout(() => w.webContents.send('doc:loadDirty', content), 50))
    return drafts.list()
  })
  ipcMain.handle('doc:draftDelete', (_e, file: string) => {
    drafts.remove(file)
    return drafts.list()
  })
  ipcMain.on('doc:draftFolder', () => shell.openPath(drafts.dir))
  // spelling
  ipcMain.handle('spell:check', (_e, lang: string, words: string[]) => spell.check(lang, words))
  ipcMain.handle('spell:suggest', (_e, lang: string, word: string) => ({ suggestions: spell.suggest(lang, word), learned: spell.isLearned(word) }))
  ipcMain.handle('spell:available', (_e, lang: string) => spell.available(lang))
  ipcMain.handle('spell:learn', (_e, word: string, learn: boolean) => {
    if (learn) spell.learn(word)
    else spell.unlearn(word)
    for (const w of BrowserWindow.getAllWindows()) w.webContents.send('spell:changed')
  })
}
