import { test, expect } from '@playwright/test'
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { launch, ROOT, type Launched } from './app'

let run: Launched | null = null
test.afterEach(async () => {
  // no question about unsaved changes on close
  await run?.page.evaluate(() => window.editor?.markSaved()).catch(() => {})
  await run?.app.close().catch(() => {})
  run = null
})

/** Config folder with image preferences already set. */
function config(dir: string, image: Record<string, unknown>) {
  const c = join(dir, 'config')
  mkdirSync(join(c, 'blattwerk'), { recursive: true })
  writeFileSync(join(c, 'blattwerk/settings.json'), JSON.stringify({ prefs: { image } }))
  return c
}

const md = (page: Launched['page']) => page.evaluate(() => window.editor!.markdown())

async function cursorToEnd(page: Launched['page']) {
  await page.evaluate(() => {
    const view = window.editor!.view
    const Sel = view.state.selection.constructor as unknown as { atEnd(d: unknown): unknown }
    view.dispatch(view.state.tr.setSelection(Sel.atEnd(view.state.doc) as never))
    view.focus()
  })
}

test('Dropping an image file copies it to ./assets', async ({}, info) => {
  const dir = info.outputPath()
  const file = join(dir, 'notiz.md')
  writeFileSync(file, 'Anfang\n')
  run = await launch({ file, config: config(dir, { onInsert: 'assets', applyToLocal: true }) })
  const { page } = run
  await cursorToEnd(page)
  const src = 'file://' + join(ROOT, 'test/corpus/images/rose.png')
  await page.evaluate((src) => {
    const write = document.getElementById('write')!
    const p = write.querySelector('p')!.getBoundingClientRect()
    const dt = new DataTransfer()
    dt.setData('text/uri-list', src)
    write.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, clientX: p.right - 2, clientY: p.top + p.height / 2, bubbles: true, cancelable: true }))
  }, src)
  await expect.poll(() => md(page)).toContain('![rose](assets/rose.png)')
  expect(await md(page)).toBe('Anfang![rose](assets/rose.png)\n')
  expect(readFileSync(join(dir, 'assets/rose.png')).equals(readFileSync(join(ROOT, 'test/corpus/images/rose.png')))).toBe(true)
  // the picture loads from the copy
  await expect(page.locator('#write .md-image-preview.md-img-loaded img')).toHaveCount(1)
})

test('Image data from the clipboard is saved as a file', async ({}, info) => {
  const dir = info.outputPath()
  const file = join(dir, 'notiz.md')
  writeFileSync(file, 'Text\n\n')
  run = await launch({ file, config: config(dir, { onInsert: 'file-assets' }) })
  const { page } = run
  await cursorToEnd(page)
  const bytes = [...readFileSync(join(ROOT, 'test/corpus/images/purple.png'))]
  await page.evaluate((bytes) => {
    const dt = new DataTransfer()
    dt.items.add(new File([new Uint8Array(bytes)], 'image.png', { type: 'image/png' }))
    document.getElementById('write')!.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }))
  }, bytes)
  await expect.poll(() => md(page)).toMatch(/!\[image-\d{8}-\d{6}\]\(notiz\.assets\/image-\d{8}-\d{6}\.png\)/)
  const saved = readdirSync(join(dir, 'notiz.assets'))
  expect(saved).toHaveLength(1)
  expect(readFileSync(join(dir, 'notiz.assets', saved[0])).equals(readFileSync(join(ROOT, 'test/corpus/images/purple.png')))).toBe(true)
})

test('Upload through a custom command', async ({}, info) => {
  const dir = info.outputPath()
  mkdirSync(join(dir, 'bilder'), { recursive: true })
  writeFileSync(join(dir, 'bilder/rosa.png'), readFileSync(join(ROOT, 'test/corpus/images/rose.png')))
  writeFileSync(join(dir, 'bilder/lila bild.png'), readFileSync(join(ROOT, 'test/corpus/images/purple.png')))
  const script = join(dir, 'hochladen.sh')
  // prints noise, then one address per image; records the document it got
  writeFileSync(script, '#!/bin/sh\necho "Uploading"\necho "$1" > "$(dirname "$0")/dokument.txt"\nshift\nfor f in "$@"; do echo "https://bilder.example/$(basename "$f" | tr " " _)"; done\n')
  chmodSync(script, 0o755)
  const file = join(dir, 'notiz.md')
  writeFileSync(file, '![Rosa](bilder/rosa.png)\n\nText <img src="bilder/lila%20bild.png" width="40">\n\n![Netz](https://example.org/x.png)\n')
  run = await launch({ file, config: config(dir, { uploader: 'command', uploaderCommand: `'${script}' \${filepath}` }) })
  const { page } = run
  await page.evaluate(() => (window as unknown as { images: { uploadAll(c: boolean): Promise<void> } }).images.uploadAll(true))
  await expect.poll(() => md(page)).toContain('https://bilder.example/rosa.png')
  expect(await md(page)).toBe('![Rosa](https://bilder.example/rosa.png)\n\nText <img src="https://bilder.example/lila_bild.png" width="40">\n\n![Netz](https://example.org/x.png)\n')
  expect(readFileSync(join(dir, 'dokument.txt'), 'utf8').trim()).toBe(file)
})

test('Renaming the document takes the image folder along', async ({}, info) => {
  const dir = info.outputPath()
  mkdirSync(join(dir, 'alt.assets'), { recursive: true })
  writeFileSync(join(dir, 'alt.assets/rosa.png'), readFileSync(join(ROOT, 'test/corpus/images/rose.png')))
  const file = join(dir, 'alt.md')
  writeFileSync(file, '# Titel\n\n![Rosa](./alt.assets/rosa.png)\n')
  run = await launch({ file, config: join(dir, 'config') })
  const { page } = run
  const r = await page.evaluate((p) => window.blattwerk.files.action({ kind: 'rename', path: p, name: 'neu.md' }), file)
  expect(r.ok).toBe(true)
  await page.evaluate((p) => window.blattwerk.files.docMoved(p), join(dir, 'neu.md'))
  await expect.poll(() => existsSync(join(dir, 'neu.assets/rosa.png'))).toBe(true)
  await expect.poll(() => (existsSync(join(dir, 'neu.md')) ? readFileSync(join(dir, 'neu.md'), 'utf8') : '')).toBe('# Titel\n\n![Rosa](./neu.assets/rosa.png)\n')
  expect(existsSync(join(dir, 'alt.assets'))).toBe(false)
})
