// Screenshots of the modes and preferences: preferences window (every area), source code mode, focus mode with
// the own theme, status bar with the word count popover, toolbar. Run via `npm run shot:modes`.
import { _electron } from '@playwright/test'
import { copyFileSync, mkdirSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
if (!process.env.BLATTWERK_HEADLESS) throw new Error('run through npm run shot:modes (headless sway) only')
const work = join(root, 'test-results/shot-modes')
rmSync(work, { recursive: true, force: true })
mkdirSync(work, { recursive: true })
const out = join(root, 'screenshots')
mkdirSync(out, { recursive: true })
const file = join(work, '01-basics.md')
copyFileSync(join(root, 'test/corpus/01-basics.md'), file)

async function start(mode = 'light') {
  const app = await _electron.launch({
    args: [join(root, 'out/main/main.cjs'), '--ozone-platform=wayland', `--color-mode=${mode}`, file],
    env: { ...process.env, XDG_CONFIG_HOME: join(work, 'config-' + mode) },
    colorScheme: null,
  })
  const page = await app.firstWindow()
  await page.waitForSelector('html[data-theme]')
  await page.setViewportSize({ width: 1000, height: 800 })
  await page.evaluate(() => document.fonts.ready)
  return { app, page }
}

const shot = async (page, name) => {
  await page.waitForTimeout(200)
  const p = join(out, name)
  await page.screenshot({ path: p })
  console.log(p)
}

/** Cursor into the block containing `needle`. */
const cursorTo = (page, needle, delta = 0) =>
  page.evaluate(([needle, delta]) => {
    const view = window.editor.view
    let t = -1
    view.state.doc.descendants((n, pos) => {
      if (t < 0 && n.isTextblock && n.textContent.includes(needle)) t = pos + 1 + n.textContent.indexOf(needle) + delta
      return t < 0
    })
    view.focus()
    view.dispatch(view.state.tr.setSelection(view.state.selection.constructor.near(view.state.doc.resolve(t))))
  }, [needle, delta])

for (const mode of ['light', 'dark']) {
  const { app, page } = await start(mode)
  const suffix = mode === 'light' ? '' : '-dark'

  // focus mode, cursor in the second paragraph
  await cursorTo(page, 'Gleicher Absatz', 3)
  await page.keyboard.press('F8')
  await page.waitForSelector('body.on-focus-mode', { state: 'attached' })
  await shot(page, `focus-mode${suffix}.png`)
  await page.click('#md-notification .btn')
  await page.keyboard.press('F8')

  // status bar with popover and a selection
  await page.evaluate(() => {
    const view = window.editor.view
    let from = -1
    view.state.doc.descendants((n, pos) => {
      if (from < 0 && n.isTextblock && n.textContent.startsWith('Ein Absatz mit')) from = pos + 1
      return from < 0
    })
    view.focus()
    view.dispatch(view.state.tr.setSelection(view.state.selection.constructor.create(view.state.doc, from, from + 60)))
  })
  await page.click('#footer-word-count')
  await shot(page, `status-bar-popover${suffix}.png`)
  await page.click('#write h1')

  // source code mode, cursor in the quote
  await cursorTo(page, 'Zweite Zeile', 6)
  await page.keyboard.press('Control+Slash')
  await page.waitForSelector('body.typora-sourceview-on', { state: 'attached' })
  await shot(page, `source-mode${suffix}.png`)
  await page.keyboard.press('Control+Slash')

  if (mode === 'light') {
    // toolbar
    await app.evaluate(({ Menu }) => Menu.getApplicationMenu().getMenuItemById('view-toolbar').click())
    await page.waitForSelector('.ty-editor-toolbar:not([hidden])')
    await cursorTo(page, 'Zweiter Absatz')
    await shot(page, 'toolbar.png')
    await app.evaluate(({ Menu }) => Menu.getApplicationMenu().getMenuItemById('view-toolbar').click())
  }

  // preferences window, every area
  const opened = app.waitForEvent('window')
  await page.keyboard.press('Control+Comma')
  const prefs = await opened
  await prefs.waitForSelector('body[data-ready]')
  await prefs.setViewportSize({ width: 900, height: 680 })
  for (const id of await prefs.$$eval('.nav-group-item', (els) => els.map((e) => e.dataset.area))) {
    if (mode === 'dark' && id !== 'appearance') continue
    await prefs.click(`.nav-group-item[data-area="${id}"]`)
    await shot(prefs, `prefs-${id}${suffix}.png`)
  }
  if (mode === 'light') {
    await prefs.fill('#prefs-search', 'math')
    await shot(prefs, 'prefs-search.png')
  }
  await app.close()
}
