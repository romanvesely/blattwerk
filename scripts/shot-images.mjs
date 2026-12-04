// Screenshots of images: context menu on an image, the dialog for renaming, the image area of the
// preferences with an uploader test. Run via `npm run shot:images` (headless sway).
import { _electron } from '@playwright/test'
import { chmodSync, cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
if (!process.env.BLATTWERK_HEADLESS) throw new Error('run through npm run shot:images (headless sway) only')
const work = join(root, 'test-results/shot-images')
rmSync(work, { recursive: true, force: true })
mkdirSync(join(work, 'config/blattwerk'), { recursive: true })
cpSync(join(root, 'test/corpus/images'), join(work, 'images'), { recursive: true })
const out = join(root, 'screenshots')
mkdirSync(out, { recursive: true })
const file = join(work, 'images.md')
writeFileSync(
  file,
  '# Images\n\nAn image alone in its paragraph stands in the middle:\n\n![Rose area](images/rose.png)\n\nTwo in the text: <img src="images/purple.png" alt="Purple" style="zoom:50%;" /> and ![Lilac](images/lilac.png).\n\n![Missing](images/missing.png)\n',
)
const script = join(work, 'upload.sh')
writeFileSync(script, '#!/bin/sh\necho "Test-Uploader"\nfor f in "$@"; do echo "https://images.example/$(basename "$f")"; done\n')
chmodSync(script, 0o755)
writeFileSync(
  join(work, 'config/blattwerk/settings.json'),
  JSON.stringify({ prefs: { image: { onInsert: 'assets', applyToLocal: true, dotSlash: true, uploader: 'command', uploaderCommand: `'${script}'` } } }),
)

const app = await _electron.launch({
  args: [join(root, 'out/main/main.cjs'), '--ozone-platform=wayland', '--color-mode=light', file],
  env: { ...process.env, XDG_CONFIG_HOME: join(work, 'config') },
  colorScheme: null,
})
const page = await app.firstWindow()
await page.waitForSelector('html[data-theme]')
await page.setViewportSize({ width: 1000, height: 800 })
await page.evaluate(async () => {
  const view = window.editor.view
  view.dispatch(view.state.tr.setSelection(view.state.selection.constructor.atStart(view.state.doc)))
  await document.fonts.ready
  await Promise.all([...document.images].map((i) => (i.complete ? null : new Promise((r) => (i.onload = i.onerror = r)))))
})
const shot = async (p, name) => {
  await p.waitForTimeout(250)
  const path = join(out, name)
  await p.screenshot({ path })
  console.log(path)
}

await shot(page, 'images-display.png')
const box = await page.locator('#write p.md-image-only .md-image-preview img').first().boundingBox()
await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2, { button: 'right' })
await page.waitForSelector('#bw-image-menu')
await shot(page, 'images-context-menu.png')
await page.click('#bw-image-menu a[data-key="rename"]')
await page.waitForSelector('.bw-image-dialog')
await shot(page, 'images-rename.png')
await page.keyboard.press('Escape')

const opened = app.waitForEvent('window')
await page.keyboard.press('Control+Comma')
const prefs = await opened
await prefs.waitForSelector('body[data-ready]')
await prefs.setViewportSize({ width: 900, height: 900 })
await prefs.click('.nav-group-item[data-area="image"]')
await shot(prefs, 'prefs-image.png')
await prefs.click('button[data-action="image.testUploader"]')
await prefs.waitForSelector('#bw-action-report')
await shot(prefs, 'prefs-image-uploader-test.png')
await page.evaluate(() => window.editor.markSaved())
await app.close()
