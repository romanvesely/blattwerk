// PDF and image through an invisible window (never shown). The HTML goes into a temporary
// file in export/ under the cache folder (app-dirs.ts; not the system's temporary folder:
// exports with embedded fonts and pictures get big).
// JavaScript is off: scripts from HTML blocks in the document do not run while exporting.

import { BrowserWindow } from 'electron'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { PageRenderer } from './exporter'
import type { PrintOptions } from './pdf'
import { t } from '../../i18n'
import { cacheDir } from '../app-dirs'

const exportDir = () => join(cacheDir(), 'export')

/** Longest side Chromium can capture in one picture. */
const MAX_IMAGE_PX = 16384
let counter = 0

/** `offscreen`: render without a window surface; a hidden window does not paint under software rendering, so a capture waits forever. */
async function withPage<T>(html: string, width: number, fn: (win: BrowserWindow) => Promise<T>, offscreen = false): Promise<T> {
  const dir = exportDir()
  mkdirSync(dir, { recursive: true })
  const file = join(dir, `page-${process.pid}-${++counter}.html`)
  writeFileSync(file, html)
  const win = new BrowserWindow({
    show: false,
    width,
    height: 1000,
    useContentSize: true,
    webPreferences: { javascript: false, sandbox: true, contextIsolation: true, backgroundThrottling: false, offscreen },
  })
  try {
    await win.loadFile(file)
    return await fn(win)
  } finally {
    win.destroy()
    rmSync(file, { force: true })
  }
}

export const electronPage: PageRenderer = {
  pdf: (html: string, opts: PrintOptions) => withPage(html, 900, (win) => win.webContents.printToPDF(opts)),

  image: (html, { width, scale }) =>
    withPage(html, width, async (win) => {
      const dbg = win.webContents.debugger
      dbg.attach('1.3')
      try {
        const metrics = (w: number, h: number) =>
          dbg.sendCommand('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: scale, mobile: false })
        await metrics(width, 800)
        const layout = await dbg.sendCommand('Page.getLayoutMetrics')
        const height = Math.max(1, Math.ceil(layout.cssContentSize.height))
        if (height * scale > MAX_IMAGE_PX || width * scale > MAX_IMAGE_PX) {
          throw new Error(t('errors.imageTooLarge', { width: width * scale, height: height * scale }))
        }
        await metrics(width, height)
        const shot = await dbg.sendCommand('Page.captureScreenshot', {
          format: 'png',
          captureBeyondViewport: true,
          clip: { x: 0, y: 0, width, height, scale: 1 },
        })
        return Buffer.from(shot.data, 'base64')
      } finally {
        dbg.detach()
      }
    }, true),
}
