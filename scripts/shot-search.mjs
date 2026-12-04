// Screenshot with the search bar open and hits. Run via `npm run shot:search` (headless sway).
import { _electron } from '@playwright/test'
import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
if (!process.env.BLATTWERK_HEADLESS) throw new Error('run through npm run shot:search (headless sway) only')
const config = join(root, 'test-results/shot-search-config')
mkdirSync(config, { recursive: true })
mkdirSync(join(root, 'screenshots'), { recursive: true })

const app = await _electron.launch({
  args: [join(root, 'out/main/main.cjs'), '--ozone-platform=wayland', '--color-mode=light', join(root, 'test', 'corpus', '01-basics.md')],
  env: { ...process.env, XDG_CONFIG_HOME: config },
  colorScheme: null,
})
const page = await app.firstWindow()
await page.waitForSelector('html[data-theme]')
await page.waitForFunction(() => !!window.editor && window.editor.view.state.doc.textContent.length > 20)
await page.evaluate(() => document.fonts.ready)
await page.keyboard.press('Control+h')
await page.keyboard.type('e')
await page.keyboard.press('Tab')
await page.keyboard.type('E')
await page.keyboard.press('F3')
await page.waitForTimeout(300)
const out = join(root, 'screenshots/search.png')
await page.screenshot({ path: out })
console.log(out, await page.textContent('#search-panel-status'))
await app.close()
