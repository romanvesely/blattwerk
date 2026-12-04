// Screenshots of the open emoji suggestion list in the own theme, light and dark.
// Run via `npm run shot:emoji`.
import { _electron } from '@playwright/test'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
if (!process.env.BLATTWERK_HEADLESS) throw new Error('run through npm run shot:emoji (headless sway) only')
const work = join(root, 'test-results/shot-emoji')
rmSync(work, { recursive: true, force: true })
mkdirSync(work, { recursive: true })
const out = join(root, 'screenshots')
mkdirSync(out, { recursive: true })
const file = join(work, 'emoji.md')
writeFileSync(file, '# Emoji\n\nFinished shortcodes: :smile: :heart: :tada: :rose: and :+1:.')

for (const mode of ['light', 'dark']) {
  const app = await _electron.launch({
    args: [join(root, 'out/main/main.cjs'), '--ozone-platform=wayland', `--color-mode=${mode}`, file],
    env: { ...process.env, XDG_CONFIG_HOME: join(work, 'config-' + mode) },
    colorScheme: null,
  })
  const page = await app.firstWindow()
  await page.waitForSelector('html[data-theme]')
  await page.setViewportSize({ width: 1000, height: 640 })
  await page.evaluate(() => document.fonts.ready)
  await page.evaluate(() => {
    const v = window.editor.view
    v.focus()
    v.dispatch(v.state.tr.setSelection(v.state.selection.constructor.atEnd(v.state.doc)))
  })
  await page.keyboard.press('Enter')
  await page.keyboard.type('A bunch of :ro')
  await page.keyboard.press('Escape')
  await page.waitForSelector('#ty-auto-suggest:not([hidden])')
  await page.keyboard.press('ArrowDown')
  await page.waitForTimeout(200)
  const p = join(out, `emoji-list${mode === 'light' ? '' : '-dark'}.png`)
  await page.screenshot({ path: p })
  console.log(p)
  await page.evaluate(() => window.editor.markSaved())
  await app.close()
}
