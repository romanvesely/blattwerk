import { test, expect } from '@playwright/test'
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { PDFDocument } from 'pdf-lib'
import { launch, clickMenu, ROOT, type Launched } from './app'
import { bookmarks } from '../src/main/export/pdf'
import { DEFAULT_ENTRIES } from '../src/main/export/settings'

let run: Launched | null = null
test.afterEach(async () => {
  await run?.app.close().catch(() => {})
  run = null
})

/** Waits until `check` stops throwing. */
async function eventually<T>(check: () => Promise<T> | T, ms = 20_000): Promise<T> {
  const end = Date.now() + ms
  for (;;) {
    try {
      return await check()
    } catch (err) {
      if (Date.now() > end) throw err
      await new Promise((r) => setTimeout(r, 200))
    }
  }
}

function setup(dir: string, pdf: object = {}) {
  const file = join(dir, '01-basics.md')
  copyFileSync(join(ROOT, 'test', 'corpus', '01-basics.md'), file)
  const out = join(dir, 'aus')
  const config = join(dir, 'config')
  mkdirSync(join(config, 'blattwerk'), { recursive: true })
  const entry = (id: string, extra: object) => ({ ...DEFAULT_ENTRIES.find((e) => e.id === id)!, saveDialog: false, ...extra })
  writeFileSync(
    join(config, 'blattwerk', 'settings.json'),
    JSON.stringify({
      sidebar: { visible: false },
      export: {
        entries: [
          entry('pdf', { pageBreakH1: true, header: { left: '${title}', center: '', right: '${today}' }, ...pdf }),
          entry('html', { outline: true }),
          entry('image', { width: 600, quality: 'medium' }),
        ],
        folder: { mode: 'custom', path: out },
      },
    }),
  )
  return { file, out, config }
}

test('PDF from 01-basics: valid, page count, bookmarks', async ({}, info) => {
  const { file, out, config } = setup(info.outputPath())
  run = await launch({ file, config })
  await clickMenu(run.app, 'export-pdf')
  const pdfPath = join(out, '01-basics.pdf')
  const pdf = await eventually(async () => PDFDocument.load(readFileSync(pdfPath)))
  const bytes = readFileSync(pdfPath)

  // two level-1 headings, page break before the second one
  expect(pdf.getPageCount()).toBe(2)
  expect(pdf.getTitle()).toBe('Grundlagen im Blütengarten')
  const marks = await bookmarks(bytes)
  expect(marks.map((m) => m.title)).toEqual([
    'Grundlagen im Blütengarten', 'Überschrift zwei', 'Überschrift drei', 'Überschrift vier', 'Überschrift fünf', 'Überschrift sechs',
    'Mit schließenden Rauten',
  ])
  expect(marks.map((m) => m.depth)).toEqual([0, 1, 2, 3, 4, 5, 0])
  expect(marks.map((m) => m.page)).toEqual([0, 0, 0, 0, 0, 0, 1])

  // the settings file keeps other keys and remembers the export
  const saved = JSON.parse(readFileSync(join(config, 'blattwerk', 'settings.json'), 'utf8'))
  expect(saved.sidebar).toBeDefined()
  expect(saved.export.last[file]).toEqual({ entryId: 'pdf', outputPath: pdfPath })
})

const hasPdftoppm = (() => {
  try {
    execFileSync('pdftoppm', ['-v'], { stdio: 'ignore' })
    return true
  } catch {
    return false
  }
})()

test('PDF in the own dark theme: page margin in the theme colour', async ({}, info) => {
  test.skip(!hasPdftoppm, 'pdftoppm missing')
  const { file, out, config } = setup(info.outputPath(), { theme: 'blattwerk-dark' })
  run = await launch({ file, config })
  await clickMenu(run.app, 'export-pdf')
  const pdfPath = join(out, '01-basics.pdf')
  await eventually(async () => PDFDocument.load(readFileSync(pdfPath)))
  // first page at 10 dpi as PPM: corner pixel lies in the margin
  const ppm = execFileSync('pdftoppm', ['-r', '10', '-f', '1', '-l', '1', '-singlefile', pdfPath])
  const header = /^P6\s+(\d+)\s+(\d+)\s+255\s/.exec(ppm.subarray(0, 32).toString('latin1'))!
  const at = header[0].length
  expect([...ppm.subarray(at, at + 3)]).toEqual([0x1f, 0x1b, 0x27])
})

test('HTML with theme and image', async ({}, info) => {
  const { file, out, config } = setup(info.outputPath())
  run = await launch({ file, config })
  await clickMenu(run.app, 'export-html')
  const htmlPath = join(out, '01-basics.html')
  const html = await eventually(() => {
    const t = readFileSync(htmlPath, 'utf8')
    if (!t.includes('</html>')) throw new Error('unfertig')
    return t
  })
  expect(html).toContain('<style id="theme_css">')
  expect(html).toContain('class="typora-export-sidebar"')
  expect(html).toContain('<h1 id="grundlagen-im-blütengarten">')
  expect(html).not.toMatch(/(href|src)="theme:/)

  await clickMenu(run.app, 'export-image')
  const pngPath = join(out, '01-basics.png')
  const png = await eventually(() => {
    const b = readFileSync(pngPath)
    if (b.length < 1000) throw new Error('unfertig')
    return b
  })
  expect(png.subarray(1, 4).toString()).toBe('PNG')
  expect(png.readUInt32BE(16)).toBe(600)
  expect(png.readUInt32BE(20)).toBeGreaterThan(600)
  expect(existsSync(join(out, '01-basics.pdf'))).toBe(false)
})

test('PDF with YAML, [toc] and footnotes: metadata and bookmarks', async ({}, info) => {
  const { out, config } = setup(info.outputPath())
  const file = join(info.outputPath(), '09-yaml-toc-footnotes.md')
  copyFileSync(join(ROOT, 'test', 'corpus', '09-yaml-toc-footnotes.md'), file)
  run = await launch({ file, config })
  await clickMenu(run.app, 'export-pdf')
  const pdfPath = join(out, '09-yaml-toc-footnotes.pdf')
  const pdf = await eventually(async () => PDFDocument.load(readFileSync(pdfPath)))
  expect(pdf.getTitle()).toBe('Blütenkunde')
  expect(pdf.getKeywords()).toBe('rosa flieder')
  const marks = await bookmarks(readFileSync(pdfPath))
  expect(marks.map((m) => [m.title, m.depth])).toEqual([
    ['YAML, Inhaltsverzeichnis, Fußnoten', 0], ['Erster Abschnitt', 1], ['Unterabschnitt', 2], ['Zweiter Abschnitt', 1],
  ])
})

test('Export settings: add, rename and reorder an entry; the menu follows', async ({}, info) => {
  const { file, config } = setup(info.outputPath())
  run = await launch({ file, config })
  const [dlg] = await Promise.all([run.app.waitForEvent('window'), clickMenu(run.app, 'export-settings')])
  await dlg.waitForSelector('#entries li')
  expect(await dlg.locator('#entries li').allTextContents()).toEqual(['PDF', 'HTML', 'Image'])
  expect(await dlg.title()).toBe('Export Settings')
  await expect(dlg.locator('#add')).toHaveText('Add')
  await expect(dlg.locator('#detail label span').nth(2)).toHaveText('Paper')
  await expect(dlg.locator('#detail select').nth(1).locator('option').last()).toHaveText('Custom')
  await dlg.selectOption('#template', 'custom')
  await dlg.click('#add')
  await expect(dlg.locator('#entries li')).toHaveCount(4)
  await dlg.fill('#detail label:first-of-type input', 'Mein Befehl')
  await dlg.locator('#detail label:first-of-type input').blur()
  await expect(dlg.locator('#entries li').last()).toHaveText('Mein Befehl')
  await dlg.click('#up')
  await expect(dlg.locator('#entries li')).toHaveText(['PDF', 'HTML', 'Mein Befehl', 'Image'])
  await dlg.locator('#entries li').first().click()
  await dlg.screenshot({ path: info.outputPath('export-settings.png') })
  const labels = await run.app.evaluate(({ Menu }) =>
    Menu.getApplicationMenu()!.getMenuItemById('file-export')!.submenu!.items.filter((i) => i.id?.startsWith('export-') && i.type === 'normal').map((i) => i.label),
  )
  expect(labels.slice(0, 4)).toEqual(['PDF', 'HTML', 'Mein Befehl', 'Image'])
  const saved = JSON.parse(readFileSync(join(config, 'blattwerk', 'settings.json'), 'utf8'))
  expect(saved.export.entries.map((e: { type: string }) => e.type)).toEqual(['pdf', 'html', 'custom', 'image'])
  expect(saved.sidebar).toBeDefined()
})
