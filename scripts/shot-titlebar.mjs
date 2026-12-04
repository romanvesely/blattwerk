// Screenshots of the unibody title bar, light and dark: with the file tree open and an unsaved
// change, with the search bar, and the whole output (grim) with the menu open from the menu button.
// Run via `npm run shot:titlebar`.
import { _electron } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
if (!process.env.BLATTWERK_HEADLESS) throw new Error('run through npm run shot:titlebar (headless sway) only')
const work = join(root, 'test-results/shot-titlebar')
rmSync(work, { recursive: true, force: true })
mkdirSync(work, { recursive: true })
const out = join(root, 'screenshots')
mkdirSync(out, { recursive: true })
const file = join(work, '12-overview.md')
copyFileSync(join(root, 'test/corpus/12-overview.md'), file)
copyFileSync(join(root, 'test/corpus/01-basics.md'), join(work, '01-basics.md'))

const shot = async (page, name) => {
  await page.waitForTimeout(250)
  const p = join(out, name)
  await page.screenshot({ path: p })
  console.log(p)
}

for (const mode of ['light', 'dark']) {
  const app = await _electron.launch({
    args: [join(root, 'out/main/main.cjs'), '--ozone-platform=wayland', `--color-mode=${mode}`, file],
    env: { ...process.env, XDG_CONFIG_HOME: join(work, 'config-' + mode) },
    colorScheme: null,
  })
  const page = await app.firstWindow()
  await page.waitForSelector('html[data-theme]')
  await page.evaluate(() => document.fonts.ready)
  await page.keyboard.press('Control+Shift+3')
  await page.waitForSelector('#typora-sidebar:not([hidden])')
  await page.evaluate(() => window.editor.view.focus())
  await page.keyboard.press('End')
  await page.keyboard.type('!')
  await page.waitForSelector('.bw-title-dirty:not([hidden])')
  await shot(page, `titlebar-${mode}.png`)
  await page.keyboard.press('Control+f')
  await page.waitForSelector('#md-searchpanel:not([hidden])')
  await shot(page, `titlebar-search-${mode}.png`)
  await page.keyboard.press('Escape')
  await page.click('#w-menu-btn')
  await page.waitForTimeout(500)
  const p = join(out, `titlebar-menu-${mode}.png`)
  execFileSync('grim', [p])
  console.log(p)
  // unsaved change: leave without the save question
  await app.evaluate(({ app }) => app.exit(0))
}
