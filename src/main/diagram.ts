// Main-process side of the diagram context menu: save dialog and clipboard.

import { BrowserWindow, ClipboardItem, clipboard, dialog, ipcMain, nativeImage } from 'electron'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'

export function setupDiagram(docPath: (win: BrowserWindow) => string | null) {
  ipcMain.handle('diagram:save', async (e, kind: 'svg' | 'png', data: string, name: string) => {
    const win = BrowserWindow.fromWebContents(e.sender)
    if (!win) return null
    const doc = docPath(win)
    const dir = doc ? join(doc, '..') : homedir()
    const r = await dialog.showSaveDialog(win, {
      defaultPath: join(dir, `${name || 'diagram'}.${kind}`),
      filters: [{ name: kind.toUpperCase(), extensions: [kind] }],
    })
    if (r.canceled || !r.filePath) return null
    writeFileSync(r.filePath, kind === 'svg' ? data : nativeImage.createFromDataURL(data).toPNG())
    return r.filePath
  })
  ipcMain.handle('diagram:copy', async (_e, png: string) => {
    const bytes = nativeImage.createFromDataURL(png).toPNG()
    await clipboard.write([new ClipboardItem({ 'image/png': new Blob([new Uint8Array(bytes)], { type: 'image/png' }) })])
  })
}
