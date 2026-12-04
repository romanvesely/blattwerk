// Screenshots (grim on the headless output) of the overview corpus file in the own theme, light
// and dark, plus the table's context menu. Inline math `$…$` switched on (off by default).
// Run via `npm run shot:overview` (headless sway).
import { _electron } from '@playwright/test'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { join, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
if (!process.env.BLATTWERK_HEADLESS) throw new Error('run through npm run shot:overview (headless sway) only')
const config = join(root, 'test-results/shot-overview-config')
rmSync(config, { recursive: true, force: true })
mkdirSync(join(root, 'screenshots'), { recursive: true })
mkdirSync(join(config, 'blattwerk'), { recursive: true })
writeFileSync(join(config, 'blattwerk', 'settings.json'), JSON.stringify({ prefs: { markdown: { inlineMath: true } } }))
// the window fills the output without border; the page starts below the menu bar (`top`)
const grim = (out, clip, top = 0) => execFileSync('grim', [...(clip ? ['-g', `${Math.round(clip.x)},${Math.round(clip.y + top)} ${Math.round(clip.width)}x${Math.round(clip.height)}`] : []), out])
const file = join(root, 'test', 'corpus', '12-overview.md')

async function open(mode) {
  const app = await _electron.launch({
    args: [join(root, 'out/main/main.cjs'), '--ozone-platform=wayland', `--color-mode=${mode}`, file],
    env: { ...process.env, XDG_CONFIG_HOME: config },
    colorScheme: null,
  })
  const page = await app.firstWindow()
  await page.waitForSelector('html[data-theme]')
  await page.waitForFunction(() => !!window.editor)
  // cursor at the end, nothing expanded; wait for fonts and formulas
  await page.evaluate(async () => {
    const view = window.editor.view
    const Sel = view.state.selection.constructor
    view.dispatch(view.state.tr.setSelection(Sel.atEnd(view.state.doc)))
    view.dom.blur()
    ;(document.querySelector('body.bw-unibody > content') ?? window).scrollTo(0, 0)
    await document.fonts.ready
    const busy = () => document.querySelector('.md-math-wait') || [...document.querySelectorAll('.md-math-container')].some((el) => !el.querySelector('svg, mjx-container'))
    for (let i = 0; i < 100 && busy(); i++) await new Promise((r) => setTimeout(r, 100))
  })
  await page.waitForTimeout(200)
  return { app, page }
}

for (const [mode, name] of [['light', 'overview-light'], ['dark', 'overview-dark']]) {
  const { app, page } = await open(mode)
  const out = join(root, 'screenshots', `${name}.png`)
  grim(out)
  console.log(out)
  if (mode === 'light') {
    const cell = page.locator('#write td').first()
    const box = await cell.boundingBox()
    await cell.click({ button: 'right' })
    await page.locator('.md-table-context-menu').waitFor()
    await page.waitForTimeout(150)
    // the menu with some of the table around it
    const menu = await page.locator('.md-table-context-menu').boundingBox()
    const x = Math.max(0, Math.min(box.x, menu.x) - 40)
    const y = Math.max(0, Math.min(box.y, menu.y) - 60)
    const clip = { x, y, width: Math.min(1000 - x, Math.max(menu.x + menu.width, box.x + box.width) - x + 60), height: menu.y + menu.height - y + 40 }
    const shot = join(root, 'screenshots', 'table-context-menu.png')
    const top = 1300 - (await page.evaluate(() => innerHeight))
    grim(shot, clip, top)
    console.log(shot)
  }
  await app.close()
}
