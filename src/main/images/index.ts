// Images in the main process: placing inserted images by rule (copy, download, write
// pasted data, upload), file actions on one image or all images, the uploader and its test, and the
// `${filename}.assets` folder that follows its document. The renderer sends destinations as written
// in the source plus the YAML values; this side knows the document path.

import { BrowserWindow, ClipboardItem, clipboard, dialog, ipcMain, nativeImage, net, shell, type MenuItemConstructorOptions } from 'electron'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { copyFile, cp, mkdir, rename, rm, writeFile } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, resolve } from 'node:path'
import { homedir, tmpdir } from 'node:os'
import { pathToFileURL } from 'node:url'
import { getPrefs, openPrefsWindow } from '../prefs'
import { settingsPath } from '../files/settings'
import { dataFileName, freeName, insertTarget, stem, urlFileName, type ImageSource, type Target } from './rules'
import { markdownDest, resolveDest, rootDirOf, type Resolved } from './paths'
import { runUpload, uploaderCommand, type UploadResult } from './upload'
import { menuLabel, t } from '../../i18n'

export interface ImagesHost {
  docPath(win: BrowserWindow): string | null
}

export type InsertItem =
  | { kind: 'path'; path: string }
  | { kind: 'url'; url: string }
  | { kind: 'data'; name: string; mime: string; bytes: Uint8Array }

export interface DocYaml {
  copyTo: string | null
  rootUrl: string | null
}

export type InsertResult =
  | { status: 'ok'; images: { dest: string; alt: string }[]; notice?: string }
  | { status: 'needSave'; folder: string }
  | { status: 'askDir'; dir: string }
  | { status: 'error'; message: string }

export type ImageOp =
  | { op: 'rename'; dest: string; to: string }
  | { op: 'moveTo' | 'copyTo'; dest: string; dir: string | null }
  | { op: 'trash' | 'show' | 'browser' | 'copyContent' | 'path'; dest: string }

let host: ImagesHost
const dataDir = () => join(dirname(settingsPath()), 'images')
const winOf = (e: Electron.IpcMainInvokeEvent) => BrowserWindow.fromWebContents(e.sender)!

interface Ctx {
  docPath: string | null
  docDir: string | null
  rootDir: string | null
}

function ctxFor(win: BrowserWindow, yaml: DocYaml): Ctx {
  const docPath = host.docPath(win)
  const docDir = docPath ? dirname(docPath) : null
  return { docPath, docDir, rootDir: rootDirOf(yaml.rootUrl, docDir) }
}

function dest(fileOrUrl: string, c: Ctx) {
  const p = getPrefs().image
  return markdownDest(fileOrUrl, { docDir: c.docDir, rootDir: c.rootDir, relative: p.relativePath, dotSlash: p.dotSlash, escape: p.escapeUrl })
}

const isDir = (p: string) => {
  try {
    return statSync(p).isDirectory()
  } catch {
    return false
  }
}

const sameFile = (a: string, b: string) => {
  try {
    return readFileSync(a).equals(readFileSync(b))
  } catch {
    return false
  }
}

/** Puts bytes or a file into `dir` under a free name; an identical file already there is reused. */
async function place(dir: string, name: string, from: { file: string } | { bytes: Uint8Array }, move = false): Promise<string> {
  await mkdir(dir, { recursive: true })
  if ('file' in from && resolve(dirname(from.file)) === resolve(dir)) return from.file
  const target = join(dir, freeName(name, (n) => {
    const p = join(dir, n)
    if (!existsSync(p)) return false
    if ('file' in from) return !sameFile(p, from.file)
    return !readFileSync(p).equals(Buffer.from(from.bytes))
  }))
  if (existsSync(target)) {
    if (move && 'file' in from) await rm(from.file)
    return target
  }
  if ('bytes' in from) await writeFile(target, from.bytes)
  else if (move) {
    try {
      await rename(from.file, target)
    } catch {
      await copyFile(from.file, target)
      await rm(from.file)
    }
  } else await copyFile(from.file, target)
  return target
}

async function download(url: string): Promise<{ name: string; bytes: Uint8Array }> {
  const res = await net.fetch(url)
  if (!res.ok) throw new Error(t('errors.downloadFailed', { status: res.status, url }))
  const bytes = new Uint8Array(await res.arrayBuffer())
  return { name: urlFileName(url, res.headers.get('content-type')), bytes }
}

/** Temporary file for uploading data or a downloaded image. */
async function tempFile(name: string, bytes: Uint8Array) {
  const dir = join(tmpdir(), 'blattwerk-upload-' + process.pid)
  await mkdir(dir, { recursive: true })
  const p = join(dir, freeName(name, (n) => existsSync(join(dir, n))))
  await writeFile(p, bytes)
  return p
}

async function upload(files: string[], docPath: string | null): Promise<UploadResult> {
  const cmd = uploaderCommand(getPrefs().image, docPath)
  if (!cmd) return { ok: false, urls: [], command: '', stdout: '', stderr: '', error: t('errors.noUploader') }
  return runUpload(cmd, files)
}

const uploadError = (r: UploadResult) => [r.error, r.stderr.trim()].filter(Boolean).join('\n')

function sourceOf(item: InsertItem): { source: ImageSource; resolved?: Resolved } {
  if (item.kind === 'data') return { source: 'data' }
  if (item.kind === 'path') return { source: 'local', resolved: { kind: 'file', path: item.path } }
  const r = resolveDest(item.url, null, null)
  return { source: r.kind === 'url' ? 'online' : 'local', resolved: r }
}

async function insert(win: BrowserWindow, items: InsertItem[], yaml: DocYaml, choice: 'createDir' | 'noCopy' | null): Promise<InsertResult> {
  const c = ctxFor(win, yaml)
  const prefs = getPrefs().image
  const plans: { item: InsertItem; target: Target }[] = []
  let notice: string | undefined
  for (const item of items) {
    const { source } = sourceOf(item)
    let target = insertTarget({ image: prefs, yamlCopyTo: yaml.copyTo, docPath: c.docPath, source, dataDir: dataDir(), home: homedir() })
    if (target.kind === 'keep' && target.notice) notice = target.notice
    if (target.kind === 'needSave') {
      if (choice !== 'noCopy') return { status: 'needSave', folder: target.folder }
      target = source === 'data' ? { kind: 'copy', dir: dataDir(), auto: true } : { kind: 'keep' }
    }
    if (target.kind === 'copy') {
      if (existsSync(target.dir) && !isDir(target.dir)) return { status: 'error', message: t('errors.notAFolder', { path: target.dir }) }
      if (!existsSync(target.dir) && !target.auto && choice !== 'createDir') return { status: 'askDir', dir: target.dir }
    }
    plans.push({ item, target })
  }
  const out: { dest: string; alt: string }[] = []
  const toUpload: { index: number; file: string }[] = []
  try {
    for (const { item, target } of plans) {
      const { resolved } = sourceOf(item)
      let file: string | null = null
      let url: string | null = null
      if (target.kind === 'keep') {
        if (resolved?.kind === 'file') file = resolved.path
        else url = item.kind === 'url' ? item.url : null
      } else if (target.kind === 'copy') {
        if (item.kind === 'data') file = await place(target.dir, item.name || dataFileName(item.mime), { bytes: item.bytes })
        else if (resolved?.kind === 'file') file = await place(target.dir, basename(resolved.path), { file: resolved.path })
        else if (resolved?.kind === 'url') {
          const d = await download(resolved.url)
          file = await place(target.dir, d.name, { bytes: d.bytes })
        }
      } else {
        // upload: local files as they are, data and online images through a temporary file
        let f: string | null = null
        if (item.kind === 'data') f = await tempFile(item.name || dataFileName(item.mime), item.bytes)
        else if (resolved?.kind === 'file') f = resolved.path
        else if (resolved?.kind === 'url') {
          const d = await download(resolved.url)
          f = await tempFile(d.name, d.bytes)
        }
        if (f) toUpload.push({ index: out.length, file: f })
        file = f
      }
      const name = file ? basename(file) : urlFileName(url ?? '', null)
      out.push({ dest: file ? dest(file, c) : (url ?? ''), alt: stem(name) })
    }
  } catch (err) {
    return { status: 'error', message: (err as Error).message }
  }
  if (toUpload.length) {
    const r = await upload(toUpload.map((u) => u.file), c.docPath)
    if (!r.ok) return { status: 'error', message: t('errors.uploadFailed') + '\n' + uploadError(r) }
    toUpload.forEach((u, i) => (out[u.index].dest = r.urls[i]))
  }
  return { status: 'ok', images: out, notice }
}

async function chooseDir(win: BrowserWindow, title: string, start: string | null) {
  const r = await dialog.showOpenDialog(win, { title, defaultPath: start ?? undefined, properties: ['openDirectory', 'createDirectory'] })
  return r.canceled ? null : (r.filePaths[0] ?? null)
}

async function imageOp(win: BrowserWindow, o: ImageOp, yaml: DocYaml): Promise<{ ok: boolean; dest?: string; error?: string }> {
  const c = ctxFor(win, yaml)
  const r = resolveDest(o.dest, c.docDir, c.rootDir)
  const file = r.kind === 'file' ? r.path : null
  const fail = (error: string) => ({ ok: false, error })
  try {
    switch (o.op) {
      case 'path':
        return { ok: true, dest: file ?? (r.kind === 'url' ? r.url : '') }
      case 'show':
        if (!file) return fail(t('errors.notLocalImage'))
        shell.showItemInFolder(file)
        return { ok: true }
      case 'browser':
        if (r.kind === 'other') return fail(t('errors.unknownAddress'))
        await shell.openExternal(file ? pathToFileURL(file).href : (r as { url: string }).url)
        return { ok: true }
      case 'copyContent': {
        const img = file ? nativeImage.createFromPath(file) : r.kind === 'url' ? nativeImage.createFromBuffer(Buffer.from((await download(r.url)).bytes)) : null
        if (!img || img.isEmpty()) return fail(t('errors.imageUnreadable'))
        const png = new Uint8Array(img.toPNG())
        await clipboard.write([new ClipboardItem({ 'image/png': new Blob([png], { type: 'image/png' }) })])
        return { ok: true }
      }
      case 'trash':
        if (!file || !existsSync(file)) return fail(t('errors.imageNotFound'))
        await shell.trashItem(file)
        return { ok: true }
      case 'rename': {
        if (!file || !existsSync(file)) return fail(t('errors.imageNotFound'))
        const to = isAbsolute(o.to) ? o.to : c.docDir ? join(c.docDir, o.to) : null
        if (!to) return fail(t('errors.docNotSaved'))
        if (existsSync(to)) return fail(t('errors.exists', { name: to }))
        await mkdir(dirname(to), { recursive: true })
        await rename(file, to)
        return { ok: true, dest: dest(to, c) }
      }
      case 'moveTo':
      case 'copyTo': {
        const dir = o.dir ?? (await chooseDir(win, o.op === 'moveTo' ? t('dialogs.image.moveTo') : t('dialogs.image.copyTo'), c.docDir))
        if (!dir) return { ok: false }
        if (file) {
          if (!existsSync(file)) return fail(t('errors.imageNotFound'))
          return { ok: true, dest: dest(await place(dir, basename(file), { file }, o.op === 'moveTo'), c) }
        }
        if (r.kind === 'url') {
          const d = await download(r.url)
          return { ok: true, dest: dest(await place(dir, d.name, { bytes: d.bytes }), c) }
        }
        return fail(t('errors.unknownAddress'))
      }
    }
  } catch (err) {
    return fail((err as Error).message)
  }
}

/** Copy or move all images (online ones are downloaded) into one folder. Map: old destination -> new. */
async function transferAll(win: BrowserWindow, dests: string[], mode: 'copy' | 'move', dir: string | null, yaml: DocYaml) {
  const c = ctxFor(win, yaml)
  const target = dir ?? (await chooseDir(win, mode === 'move' ? t('dialogs.image.moveAllTo') : t('dialogs.image.copyAllTo'), c.docDir))
  if (!target) return { ok: false, map: {} as Record<string, string> }
  const map: Record<string, string> = {}
  const errors: string[] = []
  for (const d of [...new Set(dests)]) {
    const r = resolveDest(d, c.docDir, c.rootDir)
    try {
      if (r.kind === 'file') {
        if (!existsSync(r.path)) throw new Error(t('errors.missing', { path: r.path }))
        map[d] = dest(await place(target, basename(r.path), { file: r.path }, mode === 'move'), c)
      } else if (r.kind === 'url') {
        const x = await download(r.url)
        map[d] = dest(await place(target, x.name, { bytes: x.bytes }), c)
      }
    } catch (err) {
      errors.push((err as Error).message)
    }
  }
  return { ok: true, map, dir: target, errors }
}

/** Upload local images; map: old destination -> URL. */
async function uploadAll(win: BrowserWindow, dests: string[], yaml: DocYaml) {
  const c = ctxFor(win, yaml)
  const files: [string, string][] = []
  for (const d of [...new Set(dests)]) {
    const r = resolveDest(d, c.docDir, c.rootDir)
    if (r.kind === 'file' && existsSync(r.path)) files.push([d, r.path])
  }
  if (!files.length) return { ok: false, map: {}, error: t('errors.noLocalImages') }
  const r = await upload(files.map((f) => f[1]), c.docPath)
  if (!r.ok) return { ok: false, map: {}, error: t('errors.uploadFailed') + '\n' + uploadError(r) }
  return { ok: true, map: Object.fromEntries(files.map(([d], i) => [d, r.urls[i]])) }
}

/** A small test picture (own pastel square) through the uploader; text for the dialog. */
export async function testUploader(): Promise<{ title: string; body: string; ok: boolean }> {
  const cmd = uploaderCommand(getPrefs().image, null)
  if (!cmd) return { ok: false, title: t('dialogs.uploader.test'), body: t('errors.noUploaderShort') }
  const img = nativeImage.createFromBitmap(Buffer.alloc(16 * 16 * 4, 0xd8), { width: 16, height: 16 })
  const file = await tempFile('blattwerk-test.png', new Uint8Array(img.toPNG()))
  const r = await runUpload(cmd, [file])
  await rm(file, { force: true })
  const body = [
    t('dialogs.uploader.command'), r.command, '',
    t('dialogs.uploader.output'), r.stdout.trim() || t('dialogs.uploader.empty'), '',
    ...(r.stderr.trim() ? [t('dialogs.uploader.errorOutput'), r.stderr.trim(), ''] : []),
    r.ok ? t('dialogs.uploader.url', { url: r.urls[0] }) : t('dialogs.uploader.noUrl') + ' ' + (r.error ?? ''),
  ].join('\n')
  return { ok: r.ok, title: r.ok ? t('dialogs.uploader.works') : t('dialogs.uploader.failed'), body }
}

/**
 * The document moved (rename, move: `move`) or was saved under a new name (`copy`): a
 * `${filename}.assets` folder next to the old file goes along, and the renderer rewrites the
 * references to it.
 */
export async function followAssets(win: BrowserWindow, oldPath: string, newPath: string, mode: 'move' | 'copy') {
  const from = join(dirname(oldPath), stem(oldPath) + '.assets')
  const to = join(dirname(newPath), stem(newPath) + '.assets')
  if (from === to || !isDir(from) || existsSync(to)) return
  try {
    if (mode === 'move') {
      try {
        await rename(from, to)
      } catch {
        await cp(from, to, { recursive: true })
        await rm(from, { recursive: true })
      }
    } else await cp(from, to, { recursive: true })
  } catch (err) {
    console.error('Could not move the assets folder along:', err)
    return
  }
  if (!win.isDestroyed()) win.webContents.send('images:assetsMoved', { from: stem(oldPath) + '.assets', to: stem(newPath) + '.assets' })
}

const send = (cmd: string) => () => (BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0])?.webContents.send('cmd', cmd)

/** Format › Image. */
export function imageMenuItems(): MenuItemConstructorOptions[] {
  return [
    {
      ...menuLabel('menu.format.image'),
      submenu: [
        { id: 'image-insert', ...menuLabel('menu.format.image.insert'), accelerator: 'CmdOrCtrl+Shift+I', click: send('image:insertFiles') },
        { id: 'image-syntax', ...menuLabel('menu.format.image.syntax'), click: send('image:insertSyntax') },
        { type: 'separator' },
        { id: 'image-copy-all', ...menuLabel('menu.format.image.copyAll'), click: send('image:copyAll') },
        { id: 'image-move-all', ...menuLabel('menu.format.image.moveAll'), click: send('image:moveAll') },
        { id: 'image-reload-all', ...menuLabel('menu.format.image.reloadAll'), click: send('image:reloadAll') },
        { id: 'image-upload-all', ...menuLabel('menu.format.image.uploadAll'), click: send('image:uploadAll') },
        { type: 'separator' },
        { id: 'image-preferences', ...menuLabel('menu.format.image.preferences'), click: () => openPrefsWindow() },
      ],
    },
  ]
}

export function setupImages(h: ImagesHost) {
  host = h
  ipcMain.handle('images:insert', (e, items: InsertItem[], yaml: DocYaml, choice: 'createDir' | 'noCopy' | null) => insert(winOf(e), items, yaml, choice))
  ipcMain.handle('images:chooseFiles', async (e) => {
    const win = winOf(e)
    const doc = host.docPath(win)
    const r = await dialog.showOpenDialog(win, {
      title: t('dialogs.image.insert'),
      defaultPath: doc ? dirname(doc) : undefined,
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: t('dialogs.filter.images'), extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp', 'avif', 'ico'] }, { name: t('dialogs.filter.all'), extensions: ['*'] }],
    })
    return r.canceled ? [] : r.filePaths
  })
  ipcMain.handle('images:op', (e, o: ImageOp, yaml: DocYaml) => imageOp(winOf(e), o, yaml))
  ipcMain.handle('images:transferAll', (e, dests: string[], mode: 'copy' | 'move', dir: string | null, yaml: DocYaml) => transferAll(winOf(e), dests, mode, dir, yaml))
  ipcMain.handle('images:uploadAll', (e, dests: string[], yaml: DocYaml) => uploadAll(winOf(e), dests, yaml))
  /** folder the insert rule names (for "move to ./assets"), absolute; null without a folder rule */
  ipcMain.handle('images:ruleDir', (e, yaml: DocYaml) => {
    const win = winOf(e)
    const t = insertTarget({ image: { ...getPrefs().image, applyToLocal: true }, yamlCopyTo: yaml.copyTo, docPath: host.docPath(win), source: 'local', dataDir: dataDir(), home: homedir() })
    return t.kind === 'copy' ? t.dir : null
  })
  ipcMain.handle('images:docDir', (e) => {
    const p = host.docPath(winOf(e))
    return p ? dirname(p) : null
  })
}
