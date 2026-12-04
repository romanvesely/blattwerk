// Opens a link for a window (Ctrl+click, read-only click, context menu): URLs and files other
// than markdown go to the system, markdown files back to the window (it opens them itself, after
// asking about unsaved changes), a missing target offers to create a file or folder.
//
// Tests: BLATTWERK_LINK_CREATE=file|folder|no answers the question; under BLATTWERK_HEADLESS
// without it nothing is created, and nothing goes to the system: it is listed in
// globalThis.__bwOpenedExternally instead.

import { BrowserWindow, dialog, ipcMain, shell } from 'electron'
import { mkdirSync, writeFileSync } from 'node:fs'
import { basename, dirname } from 'node:path'
import { resolveLink } from './links'
import { t } from '../../i18n'

export type LinkResult = { kind: 'anchor'; anchor: string } | { kind: 'doc'; path: string; anchor: string } | { kind: 'done' }

const headless = () => !!process.env.BLATTWERK_HEADLESS

function toSystem(how: 'url' | 'path', target: string) {
  if (headless()) {
    const g = globalThis as { __bwOpenedExternally?: string[] }
    ;(g.__bwOpenedExternally ??= []).push(target)
    return
  }
  if (how === 'url') shell.openExternal(target)
  else shell.openPath(target)
}

async function message(win: BrowserWindow, text: string, detail?: string) {
  if (headless()) return console.log('[link]', text, detail ?? '')
  await dialog.showMessageBox(win, { type: 'warning', buttons: ['OK'], message: text, detail })
}

/** What to create for a missing target: 'file', 'folder' or null (cancelled). */
async function askCreate(win: BrowserWindow, path: string, what: 'file' | 'folder' | 'either'): Promise<'file' | 'folder' | null> {
  const env = process.env.BLATTWERK_LINK_CREATE
  if (env || headless()) {
    if (env === 'file' && what !== 'folder') return 'file'
    if (env === 'folder' && what !== 'file') return 'folder'
    return null
  }
  const options: ('file' | 'folder')[] = what === 'either' ? ['file', 'folder'] : [what]
  const r = await dialog.showMessageBox(win, {
    type: 'question',
    buttons: [...options.map((o) => (o === 'file' ? t('dialogs.button.createFile') : t('dialogs.button.createFolder'))), t('dialogs.button.cancel')],
    defaultId: 0,
    cancelId: options.length,
    message: what === 'folder' ? t('dialogs.link.missingFolder', { name: basename(path) }) : t('dialogs.link.missing', { name: basename(path) }),
    detail: path,
  })
  return options[r.response] ?? null
}

export async function openLink(win: BrowserWindow, href: string, docPath: string | null, rootUrl: string | null): Promise<LinkResult> {
  const link = resolveLink(href, docPath, rootUrl)
  if (link.kind === 'anchor') return link
  if (link.kind === 'external') {
    toSystem('url', link.url)
    return { kind: 'done' }
  }
  if (link.kind === 'error') {
    await message(win, t('dialogs.link.cannotOpen'), link.message)
    return { kind: 'done' }
  }
  let path = link.path
  if (!link.exists) {
    if (!link.create) {
      await message(win, t('dialogs.link.notFound'), link.path)
      return { kind: 'done' }
    }
    const what = await askCreate(win, link.path, link.create)
    if (!what) return { kind: 'done' }
    try {
      if (what === 'folder') {
        path = link.create === 'either' ? link.folder! : link.path
        mkdirSync(path, { recursive: true })
      } else {
        mkdirSync(dirname(path), { recursive: true })
        writeFileSync(path, '', { flag: 'wx' })
      }
    } catch (err) {
      await message(win, t('dialogs.link.createFailed'), (err as Error).message)
      return { kind: 'done' }
    }
    if (what === 'folder') {
      toSystem('path', path)
      return { kind: 'done' }
    }
    return link.markdown ? { kind: 'doc', path, anchor: link.anchor } : (toSystem('path', path), { kind: 'done' })
  }
  if (link.markdown) return { kind: 'doc', path, anchor: link.anchor }
  toSystem('path', path)
  return { kind: 'done' }
}

export function setupLinks(docPath: (win: BrowserWindow) => string | null) {
  ipcMain.handle('link:open', (e, href: string, rootUrl: string | null) => {
    const win = BrowserWindow.fromWebContents(e.sender)
    if (!win) return { kind: 'done' }
    return openLink(win, href, docPath(win), rootUrl)
  })
}
