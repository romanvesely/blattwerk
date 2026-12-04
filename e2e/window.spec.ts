// Window styles: unibody (own title bar, no menu bar) and classic (system frame and menu bar).
// The menu's shortcuts must work in both, also without a visible menu bar.
import { test, expect, type ElectronApplication, type Page, type TestInfo } from '@playwright/test'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { clickMenu, launch, type Launched } from './app'

let run: Launched | null = null
test.afterEach(async () => {
  await run?.page.evaluate(() => window.editor!.markSaved()).catch(() => {})
  await run?.app.close().catch(() => {})
  run = null
})

async function start(info: TestInfo, style: 'unibody' | 'classic' | null) {
  const config = info.outputPath('config')
  if (style) {
    mkdirSync(join(config, 'blattwerk'), { recursive: true })
    writeFileSync(join(config, 'blattwerk', 'settings.json'), JSON.stringify({ prefs: { appearance: { windowStyle: style } } }))
  }
  const file = info.outputPath('note.md')
  writeFileSync(file, 'Hello world\n')
  run = await launch({ file, config })
  return { ...run, file, config }
}

/** Counts how often the application menu opens (as a popup or from the menu bar). */
async function watchMenu(app: ElectronApplication) {
  await app.evaluate(({ Menu }) => {
    const g = globalThis as unknown as { menuShown: number }
    g.menuShown = 0
    Menu.getApplicationMenu()!.on('menu-will-show', () => g.menuShown++)
  })
  return {
    shown: () => app.evaluate(() => (globalThis as unknown as { menuShown: number }).menuShown),
    close: () => app.evaluate(({ Menu, BrowserWindow }) => Menu.getApplicationMenu()!.closePopup(BrowserWindow.getAllWindows()[0])),
  }
}

/** Asks the editor window (not the preferences window) in the main process. */
const editorWin = (app: ElectronApplication, method: 'isMaximized' | 'isMenuBarVisible' | 'isMenuBarAutoHide' | 'getTitle' | 'isDestroyed') =>
  app.evaluate(({ BrowserWindow }, m) => {
    const w = BrowserWindow.getAllWindows().find((x) => !x.webContents.getURL().includes('prefs.html'))!
    return (w[m] as () => unknown).call(w)
  }, method)

/** The same shortcuts in both styles: click handlers and roles in main, editor keys. */
async function shortcutsWork(app: ElectronApplication, page: Page) {
  const body = page.locator('body')
  const md = () => page.evaluate(() => window.editor!.markdown())
  await page.evaluate(() => window.editor!.view.focus())
  // F8 (View > Focus Mode): click handler in main, reached through the renderer's key events
  await page.keyboard.press('F8')
  await expect(body).toHaveClass(/on-focus-mode/)
  await page.keyboard.press('F8')
  await expect(body).not.toHaveClass(/on-focus-mode/)
  // Ctrl+B (Format > Bold), Ctrl+Z (Edit > Undo): the editor handles them, the menu shows them
  await page.keyboard.press('Home')
  await page.keyboard.press('Shift+End')
  await page.keyboard.press('Control+b')
  await expect.poll(md).toBe('**Hello world**\n')
  await page.keyboard.press('Control+z')
  await expect.poll(md).toBe('Hello world\n')
  // Ctrl+A (Edit > Select All): an editing role, the page's own key
  await page.keyboard.press('End')
  await page.keyboard.press('Control+a')
  await expect.poll(() => page.evaluate(() => window.getSelection()!.toString().trim())).toBe('Hello world')
  // Ctrl+/ (View > Source Code Mode) and Ctrl+Shift+L (View > Sidebar): commands sent to the page
  await page.keyboard.press('Control+/')
  await expect(body).toHaveClass(/typora-sourceview-on/)
  await page.keyboard.press('Control+/')
  await expect(body).not.toHaveClass(/typora-sourceview-on/)
  await page.keyboard.press('Control+Shift+L')
  await expect(page.locator('#typora-sidebar')).toBeVisible()
  await page.keyboard.press('Control+Shift+L')
  await expect(page.locator('#typora-sidebar')).toBeHidden()
  // Shift+F12 (View > Developer Tools): a role
  const devTools = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.isDevToolsOpened())
  await page.keyboard.press('Shift+F12')
  await expect.poll(devTools).toBe(true)
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.closeDevTools())
  await expect.poll(devTools).toBe(false)
}

/** No menu shortcut depends on the menu bar: each one is handled by the page or routed through it.
 *  The editing roles (cut, copy, paste, select all) are the page's own keys. */
async function noNativeAccelerators(app: ElectronApplication) {
  const native = await app.evaluate(({ Menu }) => {
    const out: string[] = []
    const walk = (m: Electron.Menu) => {
      for (const it of m.items) {
        if (it.submenu) walk(it.submenu)
        else if (it.accelerator && it.registerAccelerator && !['cut', 'copy', 'paste', 'selectall'].includes((it.role ?? '').toLowerCase())) out.push(`${it.label} (${it.accelerator})`)
      }
    }
    walk(Menu.getApplicationMenu()!)
    return out
  })
  expect(native).toEqual([])
}

/** Ctrl+S (File > Save), then Ctrl+W (File > Close, a role) closes the window and the app. */
async function closeWithCtrlW(app: ElectronApplication, page: Page) {
  await page.evaluate(() => window.editor!.view.focus())
  await page.keyboard.press('Control+s')
  await expect.poll(() => page.evaluate(() => window.editor!.dirty())).toBe(false)
  const closed = app.waitForEvent('close')
  // the window may be gone before the key is released
  await page.keyboard.press('Control+w').catch(() => {})
  await closed
  run = null
}

test('Unibody: own title bar with file name, menu button, window buttons and working shortcuts', async ({}, info) => {
  const { app, page } = await start(info, null)
  const bar = page.locator('#top-titlebar')
  await expect(bar).toBeVisible()
  await expect(page.locator('body')).toHaveClass(/bw-unibody/)
  await expect(page.locator('body')).not.toHaveClass(/native-window/)
  for (const id of ['w-menu-btn', 'w-min', 'w-max', 'w-close']) await expect(page.locator('#' + id)).toBeVisible()
  await expect(page.locator('#w-restore')).toBeHidden()
  // about 30 px high, and the sidebar starts below it
  const box = (await bar.boundingBox())!
  expect(box.y).toBe(0)
  expect(Math.round(box.height)).toBe(30)
  expect(await page.evaluate(() => getComputedStyle(document.body).getPropertyValue('--title-bar-height').trim())).toMatch(/^calc\(30px|^30px/)
  await page.keyboard.press('Control+Shift+L')
  const side = (await page.locator('#typora-sidebar').boundingBox())!
  expect(Math.round(side.y)).toBe(30)
  await page.keyboard.press('Control+Shift+L')

  // file name, unsaved mark, saved again
  const title = page.locator('#w-titlebar-title .bw-title-name')
  const dirty = page.locator('#w-titlebar-title .bw-title-dirty')
  await expect(title).toHaveText('note.md')
  await expect(dirty).toBeHidden()
  await page.evaluate(() => window.editor!.view.focus())
  await page.keyboard.press('End')
  await page.keyboard.type('!')
  await expect(dirty).toBeVisible()
  await expect(dirty).toHaveText('•')
  await expect(title).toHaveText('note.md')
  await page.keyboard.press('Control+s')
  await expect(dirty).toBeHidden()
  await page.keyboard.press('Control+a')
  await page.keyboard.type('Hello world')
  await page.keyboard.press('Control+s')
  await expect(dirty).toBeHidden()

  // the menu: from the button, a right click on the bar and a lone Alt
  const menu = await watchMenu(app)
  await page.click('#w-menu-btn')
  await expect.poll(menu.shown).toBe(1)
  await menu.close()
  await page.click('#w-titlebar-title', { button: 'right', force: true })
  await expect.poll(menu.shown).toBe(2)
  await menu.close()
  await page.evaluate(() => window.editor!.view.focus())
  await page.keyboard.press('Alt')
  await expect.poll(menu.shown).toBe(3)
  await menu.close()
  // Alt as part of a shortcut does not open it
  await page.keyboard.press('Alt+ArrowDown')
  await page.waitForTimeout(200)
  expect(await menu.shown()).toBe(3)

  await noNativeAccelerators(app)
  await shortcutsWork(app, page)
  // the bar keeps its size when zoomed (View > Zoom In)
  await page.keyboard.press('Control+Shift+=')
  await expect.poll(() => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.getZoomFactor())).toBeGreaterThan(1)
  await expect.poll(async () => Math.round((await bar.boundingBox())!.height * (await page.evaluate(() => window.blattwerk.win.zoomFactor())))).toBe(30)
  await page.keyboard.press('Control+Shift+0')

  // full screen hides the bar
  await page.keyboard.press('F11')
  await expect(bar).toBeHidden()
  await expect.poll(() => page.evaluate(() => document.querySelector('body > content')!.getBoundingClientRect().top)).toBe(0)
  await page.keyboard.press('F11')
  await expect(bar).toBeVisible()
  await closeWithCtrlW(app, page)
})

test('Unibody: minimize, maximize and restore, double click, then the close button closes the window', async ({}, info) => {
  const { app, page } = await start(info, 'unibody')
  // sway tiles its windows and ignores maximize requests: a stand-in window manager answers them
  await app.evaluate(({ BrowserWindow }) => {
    const w = BrowserWindow.getAllWindows()[0]
    const g = globalThis as unknown as { calls: string[] }
    g.calls = []
    let max = false
    w.isMaximized = () => max
    w.maximize = () => (g.calls.push('maximize'), (max = true), w.emit('maximize'))
    w.unmaximize = () => (g.calls.push('unmaximize'), (max = false), w.emit('unmaximize'))
    w.minimize = () => void g.calls.push('minimize')
  })
  const calls = () => app.evaluate(() => (globalThis as unknown as { calls: string[] }).calls.join(' '))
  await page.click('#w-min')
  await expect.poll(calls).toBe('minimize')
  await page.click('#w-max')
  await expect.poll(calls).toBe('minimize maximize')
  await expect(page.locator('#w-restore')).toBeVisible()
  await expect(page.locator('#w-max')).toBeHidden()
  await expect(page.locator('body')).toHaveClass(/bw-maximized/)
  await page.click('#w-restore')
  await expect.poll(calls).toBe('minimize maximize unmaximize')
  await expect(page.locator('#w-max')).toBeVisible()
  await expect(page.locator('#w-restore')).toBeHidden()
  // a double click on the bar (not on a button) maximizes, unless the system just did
  await page.waitForTimeout(600)
  await page.dblclick('#w-titlebar-title', { force: true })
  await expect.poll(calls).toBe('minimize maximize unmaximize maximize')
  await page.dblclick('#w-titlebar-title', { force: true })
  await page.waitForTimeout(300)
  expect(await calls()).toBe('minimize maximize unmaximize maximize')
  await page.dblclick('#w-min')
  await page.waitForTimeout(300)
  expect(await calls()).toBe('minimize maximize unmaximize maximize minimize minimize')

  const closed = app.waitForEvent('close')
  await page.click('#w-close')
  await closed
  run = null
})

test('Classic: system frame with menu bar, no title bar, the same shortcuts', async ({}, info) => {
  const { app, page } = await start(info, 'classic')
  await expect(page.locator('#top-titlebar')).toHaveCount(0)
  await expect(page.locator('body')).toHaveClass(/native-window/)
  await expect(page.locator('body')).not.toHaveClass(/bw-unibody/)
  expect(await page.evaluate(() => document.querySelector('body > content')!.getBoundingClientRect().top)).toBe(0)
  expect(await editorWin(app, 'isMenuBarVisible')).toBe(true)
  expect(await editorWin(app, 'isMenuBarAutoHide')).toBe(false)
  await expect.poll(() => editorWin(app, 'getTitle')).toBe('note.md – blattwerk')
  await noNativeAccelerators(app)
  await shortcutsWork(app, page)

  // "Hide menu bar until Alt is pressed" in the preferences writes conf.user.json and applies at once
  const prefsOpened = app.waitForEvent('window')
  await clickMenu(app, 'file-preferences')
  const prefs = await prefsOpened
  await prefs.click('[data-area="appearance"]')
  await prefs.locator('[data-external="conf.autoHideMenuBar"] input').check()
  await expect.poll(() => editorWin(app, 'isMenuBarAutoHide')).toBe(true)
  const confText = readFileSync(join(info.outputPath('config'), 'blattwerk', 'conf.user.json'), 'utf8')
  expect(confText).toContain('"autoHideMenuBar": true')
  expect(confText).toContain('// Hide the menu bar until Alt is pressed.')
  await prefs.locator('[data-external="conf.autoHideMenuBar"] input').uncheck()
  await expect.poll(() => editorWin(app, 'isMenuBarAutoHide')).toBe(false)
  expect(await editorWin(app, 'isMenuBarVisible')).toBe(true)
})
