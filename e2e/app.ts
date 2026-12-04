// Starts the built app for a test: own config folder, optional extra theme folder (runtime only).
import { _electron, type ElectronApplication, type Page } from '@playwright/test'
import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'

export const ROOT = resolve(import.meta.dirname, '..')
/** Folder with third-party themes from BLATTWERK_EXTRA_THEMES; tests that need it skip without it. */
export const EXTRA_THEMES = process.env.BLATTWERK_EXTRA_THEMES ?? ''

export interface Launched {
  app: ElectronApplication
  page: Page
}

export async function launch(opts: { file?: string; config: string; args?: string[]; themeDir?: boolean }): Promise<Launched> {
  if (process.platform === 'linux' && (!process.env.WAYLAND_DISPLAY || !process.env.BLATTWERK_HEADLESS)) throw new Error('run through npm run e2e (headless sway) only')
  mkdirSync(opts.config, { recursive: true })
  const app = await _electron.launch({
    args: [
      join(ROOT, 'out/main/main.cjs'),
      '--ozone-platform=wayland',
      ...(opts.themeDir && EXTRA_THEMES ? [`--theme-dir=${EXTRA_THEMES}`] : []),
      ...(opts.args?.some((a) => a.startsWith('--color-mode=')) ? [] : ['--color-mode=light']),
      ...(opts.args ?? []),
      ...(opts.file ? [opts.file] : []),
    ],
    env: { ...process.env, XDG_CONFIG_HOME: opts.config } as Record<string, string>,
    // Playwright emulates a light colour scheme by default; the app follows the system instead
    colorScheme: null,
  })
  const page = await app.firstWindow()
  await page.waitForSelector('html[data-theme]')
  await page.waitForFunction(() => !!window.editor)
  return { app, page }
}

/** Clicks a menu item by id in the main process. */
export async function clickMenu(app: ElectronApplication, id: string) {
  await app.evaluate(({ Menu, BrowserWindow }, id) => {
    const item = Menu.getApplicationMenu()?.getMenuItemById(id)
    if (!item) throw new Error('menu item missing: ' + id)
    item.click(undefined, BrowserWindow.getAllWindows()[0], undefined as never)
  }, id)
}

/** Title of the first window (shows • while there are unsaved changes). */
export const winTitle = (app: ElectronApplication) => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getTitle())
