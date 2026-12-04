import { describe, it, expect } from 'vitest'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { PDFDocument, PDFHexString, PDFName } from 'pdf-lib'
import {
  addEntry, applyYamlOverrides, DEFAULT_ENTRIES, DEFAULT_SETTINGS, loadExportSettings, moveEntry, removeEntry, renameEntry,
  saveExportSettings, TEMPLATES,
} from '../../src/main/export/settings'
import { defaultOutputPath, imageRewriter, runExport } from '../../src/main/export/exporter'
import { bookmarks, finishPdf, headerFooterTemplate, printOptions } from '../../src/main/export/pdf'

mkdirSync(join(__dirname, '../../test-results'), { recursive: true })
const scratch = () => mkdtempSync(join(__dirname, '../../test-results/einst-'))

describe('Export settings', () => {
  it('only the export key is written, the others stay', () => {
    const file = join(scratch(), 'settings.json')
    writeFileSync(file, JSON.stringify({ theme: { light: 'x' }, sidebar: { visible: true } }))
    const s = loadExportSettings(file)
    expect(s.entries.map((e) => e.id)).toEqual(DEFAULT_ENTRIES.map((e) => e.id))
    saveExportSettings(file, { ...s, pandocPath: '/p/pandoc' })
    const all = JSON.parse(readFileSync(file, 'utf8'))
    expect(all.theme).toEqual({ light: 'x' })
    expect(all.sidebar).toEqual({ visible: true })
    expect(loadExportSettings(file).pandocPath).toBe('/p/pandoc')
  })

  it('export list: add, rename, reorder, delete', () => {
    let list = DEFAULT_ENTRIES.slice(0, 3)
    list = addEntry(list, TEMPLATES.find((t) => t.id === 'custom')!, 'Mein Befehl')
    list = addEntry(list, DEFAULT_ENTRIES[0])
    expect(list.map((e) => e.id)).toEqual(['pdf', 'html', 'html-plain', 'custom', 'pdf-2'])
    list = renameEntry(list, 'pdf-2', 'PDF A5')
    list = renameEntry(list, 'html', '  ')
    expect(list.map((e) => e.name)).toEqual(['PDF', 'HTML', 'HTML (Without Styles)', 'Mein Befehl', 'PDF A5'])
    list = moveEntry(list, 'pdf-2', -1)
    list = moveEntry(list, 'pdf', -1)
    expect(list.map((e) => e.id)).toEqual(['pdf', 'html', 'html-plain', 'pdf-2', 'custom'])
    expect(removeEntry(list, 'html').map((e) => e.id)).toEqual(['pdf', 'html-plain', 'pdf-2', 'custom'])
  })

  it('YAML overrides: all, per type, per entry', () => {
    const pdf = DEFAULT_ENTRIES[0]
    const meta = { export: { theme: 'rosa', pdf: { paper: 'A5', margins: { top: 5 } }, 'pdf-2': { paper: 'Letter' }, command: 'rm -rf /' } }
    const e = applyYamlOverrides(pdf, meta)
    expect(e.theme).toBe('rosa')
    expect(e.paper).toBe('A5')
    expect(e.margins).toEqual({ top: 5, right: 18, bottom: 18, left: 18 })
    expect(applyYamlOverrides({ ...pdf, id: 'pdf-2' }, meta).paper).toBe('Letter')
    expect(applyYamlOverrides({ ...TEMPLATES[5] }, meta).command).toBe('')
  })

  it('target path: document folder or export folder', () => {
    const pdf = DEFAULT_ENTRIES[0]
    // native paths: the folder of the document or the export folder, joined by the system's rules
    expect(defaultOutputPath('/a/b/Text.md', pdf, DEFAULT_SETTINGS)).toBe(join('/a/b', 'Text.pdf'))
    expect(defaultOutputPath('/a/b/Text.md', pdf, { ...DEFAULT_SETTINGS, folder: { mode: 'custom', path: '/aus' } })).toBe(join('/aus', 'Text.pdf'))
  })

  it('image paths relative to the target folder, typora-root-url', () => {
    const rw = imageRewriter('/a/doc', '/a/doc', '/a/aus')!
    expect(rw('bilder/rosa.png')).toBe('../doc/bilder/rosa.png')
    expect(rw('https://x/y.png')).toBe('https://x/y.png')
    expect(rw('Bild%20eins.png')).toBe('../doc/Bild%20eins.png')
    expect(imageRewriter('/a/doc', '/a/doc', '/a/doc')).toBeUndefined()
    expect(imageRewriter('/a/wurzel', '/a/doc', '/a/doc')!('/b.png')).toBe('../wurzel/b.png')
  })
})

describe('Custom command', () => {
  // the command runs in the system's shell: /bin/sh, cmd.exe on Windows
  const win = process.platform === 'win32'
  it('variables, stdin, output', async () => {
    const dir = scratch()
    const doc = join(dir, 'notiz.md')
    writeFileSync(doc, '')
    const out = join(dir, 'notiz.txt')
    const entry = { ...TEMPLATES.find((t) => t.id === 'custom')!, showOutput: true, command: win
      ? 'findstr "^" > "${outputPath}" & echo ${title},${currentFolder},${farbe},${today}'
      : 'cat > "${outputPath}"; echo "${title},${currentFolder},${farbe},${today}"' }
    const r = await runExport({
      entry, source: '---\ntitle: Notiz\nfarbe: rosa\n---\nText\n', docPath: doc, outputPath: out,
      settings: DEFAULT_SETTINGS, sheets: () => null, now: new Date(2026, 11, 3),
    })
    expect(readFileSync(out, 'utf8')).toContain('Text')
    expect(r.output).toBe(`Notiz,${dir},rosa,2026-12-03`)
  })
  it('an error of the command is reported', async () => {
    const entry = { ...TEMPLATES.find((t) => t.id === 'custom')!, command: win ? 'echo kaputt>&2 & exit 3' : 'echo kaputt >&2; exit 3' }
    await expect(runExport({ entry, source: '', docPath: null, outputPath: join(scratch(), 'x'), settings: DEFAULT_SETTINGS, sheets: () => null })).rejects.toThrow(
      /error 3:\nkaputt/,
    )
  })
})

describe('PDF without a window', () => {
  it('print options: paper, margins in inches, header/footer only when filled', () => {
    const o = printOptions({ ...DEFAULT_ENTRIES[0], paper: 'custom', paperSize: { width: 254, height: 127 }, margins: { top: 25.4, right: 0, bottom: 12.7, left: 0 } }, {})
    expect(o.pageSize).toEqual({ width: 10, height: 5 })
    expect(o.margins).toEqual({ top: 1, right: 0, bottom: 0.5, left: 0 })
    expect(o.displayHeaderFooter).toBe(true)
    expect(o.headerTemplate).toBe('<span></span>')
    const none = printOptions({ ...DEFAULT_ENTRIES[0], footer: { left: '', center: '', right: '' } }, {})
    expect(none.displayHeaderFooter).toBe(false)
  })
  it('header and footer: page counter and variables', () => {
    const t = headerFooterTemplate({ left: '${title}', center: 'Seite ${pageNo} von ${pageCount}', right: '${datum}' }, { title: 'A<B', datum: '2026' }, { top: 0, right: 10, bottom: 0, left: 10 })
    expect(t).toContain('>A&lt;B</div>')
    expect(t).toContain('Seite <span class="pageNumber"></span> von <span class="totalPages"></span>')
    expect(t).toContain('>2026</div>')
  })
  it('metadata from YAML, bookmarks without positions are left out with a warning', async () => {
    const src = await PDFDocument.create()
    src.addPage()
    const { pdf, warnings } = await finishPdf(await src.save(), {
      headings: [{ level: 1, text: 'A', id: 'a' }], bookmarks: true, title: 'Titel', meta: { author: 'Ich', tags: ['x', 'y'], description: 'Worum' },
    })
    const doc = await PDFDocument.load(pdf)
    expect(doc.getTitle()).toBe('Titel')
    expect(doc.getAuthor()).toBe('Ich')
    expect(doc.getSubject()).toBe('Worum')
    expect(doc.getKeywords()).toBe('x y')
    expect(warnings.length).toBe(1)
    expect(await bookmarks(pdf)).toEqual([])
  })
  it('a heading that wraps keeps its bookmark (Chromium drops the space at the line break)', async () => {
    const src = await PDFDocument.create()
    const page = src.addPage()
    const ctx = src.context
    const item = ctx.nextRef()
    const root = ctx.nextRef()
    ctx.assign(item, ctx.obj({ Title: PDFHexString.fromText('Ein langer Titel, derumbricht'), Parent: root, Dest: [page.ref, 'XYZ', 0, 700, null] }))
    ctx.assign(root, ctx.obj({ Type: 'Outlines', First: item, Last: item, Count: 1 }))
    src.catalog.set(PDFName.of('Outlines'), root)
    const { pdf, warnings } = await finishPdf(await src.save(), {
      headings: [{ level: 1, text: 'Ein langer Titel, der umbricht', id: 'x' }], bookmarks: true, title: 'T', meta: {},
    })
    expect(warnings).toEqual([])
    expect(await bookmarks(pdf)).toEqual([{ title: 'Ein langer Titel, der umbricht', page: 0, depth: 0 }])
  })
})
