// Main-process side of export and import: menu File → Export / Import, the simple
// export settings window, running exports. main.ts wires it in with setupExport().

import { BrowserWindow, dialog, ipcMain, shell, type MenuItemConstructorOptions } from 'electron'
import { existsSync, readFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { settingsPath } from '../files/settings'
import { diagramVars, type SheetFiles } from './css'
import { afterCommand, defaultOutputPath, effectiveEntry, runExport } from './exporter'
import { importFile } from './import'
import { splitFrontMatter } from './markdown'
import { electronPage } from './page'
import { prepareRenderers, type RenderRequest, type RenderResponse } from './prerender'
import { IMPORT_FORMATS, PandocMissing, run } from './pandoc'
import {
  addEntry, loadExportSettings, moveEntry, removeEntry, renameEntry, saveExportSettings, TEMPLATES,
  type ExportEntry, type ExportSettings,
} from './settings'
import dialogHtml from './dialog.html?raw'
import { menuLabel, t, type Key } from '../../i18n'
import exportEn from '../../i18n/en/export'

export interface ExportHost {
  /** file shown in the window (null: unsaved) */
  docPath(win: BrowserWindow): string | null
  /** sheets for a theme ('' = current; print: dark mode falls back to the light theme) */
  sheets(theme: string, print: boolean): SheetFiles | null
  /** theme names for the settings window */
  themeNames(): string[]
  /** open a markdown file in a new window */
  openFile(path: string): void
  rebuildMenu(): void
}

let host: ExportHost
let settingsWin: BrowserWindow | null = null
const load = () => loadExportSettings(settingsPath())
const save = (s: ExportSettings) => {
  saveExportSettings(settingsPath(), s)
  host.rebuildMenu()
}

const target = () => BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows().find((w) => w !== settingsWin)

/** Current markdown of the window: from the editor (unsaved changes included), else from disk. */
async function markdownOf(win: BrowserWindow, path: string | null): Promise<string> {
  try {
    const md = await win.webContents.executeJavaScript('window.editor ? window.editor.markdown() : null')
    if (typeof md === 'string') return md
  } catch {
    // renderer not ready: fall back to the file
  }
  return path && existsSync(path) ? readFileSync(path, 'utf8') : ''
}

/** Formulas and diagrams as SVG from the window's renderer (src/renderer/export-render.ts). */
async function renderIn(win: BrowserWindow, req: RenderRequest): Promise<RenderResponse> {
  const res = await win.webContents.executeJavaScript(`window.blattwerkExportRender(${JSON.stringify(req)})`)
  if (!res || !Array.isArray(res.math) || !Array.isArray(res.diagrams)) throw new Error(t('errors.noWindowAnswer'))
  return res as RenderResponse
}

function report(win: BrowserWindow | undefined, type: 'error' | 'warning' | 'info', message: string, detail: string) {
  const opts = { type, message, detail, buttons: ['OK'] }
  if (process.env.BLATTWERK_HEADLESS) {
    // tests: never block on a dialog
    console.error(`[export] ${message}: ${detail}`)
    return
  }
  if (win) dialog.showMessageBox(win, opts)
  else dialog.showMessageBox(opts)
}

type Mode = 'new' | 'previous' | 'overwrite'

export async function exportWith(win: BrowserWindow, entryId: string, mode: Mode = 'new'): Promise<string | null> {
  const settings = load()
  const docPath = host.docPath(win)
  const last = settings.last[docPath ?? '']
  const base = settings.entries.find((e) => e.id === entryId)
  if (!base) return null
  const source = await markdownOf(win, docPath)
  const entry = effectiveEntry(base, splitFrontMatter(source).meta, settings)

  let outputPath = mode !== 'new' && last?.entryId === entryId ? last.outputPath : defaultOutputPath(docPath, entry, settings)
  const ask = mode === 'overwrite' ? false : mode === 'previous' ? true : entry.saveDialog !== false
  if (ask) {
    const r = await dialog.showSaveDialog(win, {
      title: t('export.saveAs', { name: entry.name }),
      defaultPath: outputPath,
      filters: [{ name: entry.name, extensions: [entry.extension.replace(/^\./, '')] }, { name: t('dialogs.filter.all'), extensions: ['*'] }],
    })
    if (r.canceled || !r.filePath) return null
    outputPath = r.filePath
  }

  win.setProgressBar(2)
  try {
    // diagrams in the export theme's colours (sheets as runExport picks them: none for plain HTML, light for PDF)
    const vars = entry.type === 'html-plain' ? {} : diagramVars(host.sheets(entry.theme ?? '', entry.type === 'pdf'))
    const renderers = ['html', 'html-plain', 'pdf', 'image'].includes(entry.type) ? await prepareRenderers(source, (req) => renderIn(win, req), vars) : undefined
    const res = await runExport({ entry: base, source, docPath, outputPath, settings, sheets: host.sheets, page: electronPage, renderers })
    const fresh = load()
    fresh.last = { ...fresh.last, [docPath ?? '']: { entryId, outputPath } }
    save(fresh)
    if (res.warnings.length) report(win, 'warning', t('export.withWarnings'), res.warnings.join('\n'))
    if (res.output) report(win, 'info', t('export.commandOutput'), res.output)
    await afterExport(entry, source, docPath, outputPath, win)
    return outputPath
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    report(win, 'error', err instanceof PandocMissing ? t('export.pandocNeeded') : t('export.failed', { name: basename(outputPath) }), msg)
    return null
  } finally {
    if (!win.isDestroyed()) win.setProgressBar(-1)
  }
}

async function afterExport(entry: ExportEntry, source: string, docPath: string | null, outputPath: string, win: BrowserWindow) {
  switch (entry.after) {
    case 'folder':
      shell.showItemInFolder(outputPath)
      break
    case 'file':
      await shell.openPath(outputPath)
      break
    case 'command': {
      const cmd = afterCommand(entry, source, docPath, outputPath)
      if (!cmd.trim()) break
      const r = await run('/bin/sh', ['-c', cmd], { cwd: dirname(outputPath) })
      if (r.code !== 0) report(win, 'error', t('export.afterCommandFailed'), (r.stdout + r.stderr).trim())
      break
    }
  }
}

async function importDialog() {
  const win = target()
  const exts = Object.keys(IMPORT_FORMATS)
  const opts = { properties: ['openFile' as const], filters: [{ name: t('dialogs.filter.importable'), extensions: exts }] }
  const r = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
  if (r.canceled || !r.filePaths[0]) return
  try {
    host.openFile(await importFile(r.filePaths[0], load().pandocPath))
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    report(win, 'error', err instanceof PandocMissing ? t('export.pandocNeeded') : t('export.importFailed'), msg)
  }
}

function openSettings() {
  if (settingsWin && !settingsWin.isDestroyed()) return settingsWin.focus()
  settingsWin = new BrowserWindow({
    width: 860,
    height: 640,
    title: t('export.settingsTitle'),
    show: !process.env.BLATTWERK_HIDDEN,
    autoHideMenuBar: true,
    webPreferences: { preload: join(__dirname, '../preload/preload.cjs'), sandbox: true, contextIsolation: true },
  })
  settingsWin.setMenu(null)
  settingsWin.on('closed', () => (settingsWin = null))
  settingsWin.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(dialogPage()))
}

/** dialog.html with its texts (export.dialog.* and the title) in the UI language as `T`. */
function dialogPage() {
  const texts: Record<string, string> = { title: t('export.settingsTitle') }
  for (const k of Object.keys(exportEn)) if (k.startsWith('dialog.')) texts[k.slice(7)] = t(`export.${k}` as Key)
  const json = JSON.stringify(texts).replace(/</g, '\\u003c')
  return dialogHtml.replace('/*TEXTS*/{}', () => json)
}

export type ManageOp =
  | { op: 'add'; template: string }
  | { op: 'rename'; id: string; name: string }
  | { op: 'move'; id: string; by: -1 | 1 }
  | { op: 'remove'; id: string }
  | { op: 'update'; entry: ExportEntry }
  | { op: 'global'; pandocPath?: string; folder?: ExportSettings['folder']; yamlOverrides?: boolean }

export function manage(s: ExportSettings, m: ManageOp): ExportSettings {
  switch (m.op) {
    case 'add': {
      const t = TEMPLATES.find((x) => x.id === m.template)
      return t ? { ...s, entries: addEntry(s.entries, t) } : s
    }
    case 'rename':
      return { ...s, entries: renameEntry(s.entries, m.id, m.name) }
    case 'move':
      return { ...s, entries: moveEntry(s.entries, m.id, m.by) }
    case 'remove':
      return { ...s, entries: removeEntry(s.entries, m.id) }
    case 'update':
      return { ...s, entries: s.entries.map((e) => (e.id === m.entry.id ? { ...m.entry, id: e.id, type: e.type } : e)) }
    case 'global': {
      const { op: _op, ...rest } = m
      return { ...s, ...Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== undefined)) }
    }
  }
}

export function setupExport(h: ExportHost) {
  host = h
  ipcMain.handle('export:settings', () => ({ settings: load(), templates: TEMPLATES, themes: host.themeNames() }))
  ipcMain.handle('export:manage', (_e, m: ManageOp) => {
    const next = manage(load(), m)
    save(next)
    return next
  })
  ipcMain.handle('export:choose', async (e, kind: 'file' | 'folder', current: string) => {
    const win = BrowserWindow.fromWebContents(e.sender) ?? undefined
    const opts = { defaultPath: current || undefined, properties: [kind === 'folder' ? ('openDirectory' as const) : ('openFile' as const)] }
    const r = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
    return r.canceled ? null : (r.filePaths[0] ?? null)
  })
}

/** File → Import / Export. */
export function exportMenuItems(): MenuItemConstructorOptions[] {
  const s = load()
  const withWin = (fn: (w: BrowserWindow) => unknown) => (_i: unknown, w?: unknown) => {
    const win = (w as BrowserWindow | undefined) ?? target()
    if (win) fn(win)
  }
  const lastOf = (w: BrowserWindow) => load().last[host.docPath(w) ?? '']
  return [
    { id: 'file-import', ...menuLabel('menu.file.import'), click: () => importDialog() },
    {
      id: 'file-export',
      ...menuLabel('menu.file.export'),
      submenu: [
        ...s.entries.map((e) => ({ id: `export-${e.id}`, label: e.name, click: withWin((w) => exportWith(w, e.id)) })),
        { type: 'separator' },
        {
          id: 'export-previous',
          ...menuLabel('menu.file.export.previous'),
          click: withWin((w) => {
            const last = lastOf(w)
            if (last) exportWith(w, last.entryId, 'previous')
          }),
        },
        {
          id: 'export-overwrite',
          ...menuLabel('menu.file.export.overwrite'),
          click: withWin((w) => {
            const last = lastOf(w)
            if (last) exportWith(w, last.entryId, 'overwrite')
          }),
        },
        { type: 'separator' },
        { id: 'export-settings', ...menuLabel('menu.file.export.settings'), click: () => openSettings() },
      ],
    },
  ]
}
