// Formulas and diagrams as SVG: rendering in the window and in HTML/PDF exports.
import { test, expect } from '@playwright/test'
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFRawStream, decodePDFRawStream } from 'pdf-lib'
import { launch, clickMenu, ROOT, type Launched } from './app'
import { DEFAULT_ENTRIES } from '../src/main/export/settings'

let run: Launched | null = null
test.afterEach(async () => {
  await run?.app.close().catch(() => {})
  run = null
})

async function eventually<T>(check: () => Promise<T> | T, ms = 30_000): Promise<T> {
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

function setup(dir: string, name: string, theme = '') {
  const file = join(dir, name)
  copyFileSync(join(ROOT, 'test', 'corpus', name), file)
  const out = join(dir, 'aus')
  const config = join(dir, 'config')
  mkdirSync(join(config, 'blattwerk'), { recursive: true })
  const entry = (id: string) => ({ ...DEFAULT_ENTRIES.find((e) => e.id === id)!, saveDialog: false, ...(id === 'html-plain' ? {} : { theme }) })
  writeFileSync(
    join(config, 'blattwerk', 'settings.json'),
    JSON.stringify({ sidebar: { visible: false }, export: { entries: [entry('pdf'), entry('html'), entry('html-plain')], folder: { mode: 'custom', path: out } } }),
  )
  return { file, out, config }
}

/** All page content streams (and form objects) of a PDF, decoded. */
async function contentStreams(pdf: Buffer): Promise<string> {
  const doc = await PDFDocument.load(pdf)
  let out = ''
  const add = (s: unknown) => {
    if (s instanceof PDFRawStream) out += new TextDecoder('latin1').decode(decodePDFRawStream(s).decode()) + '\n'
  }
  for (const p of doc.getPages()) {
    const c = p.node.Contents()
    if (c instanceof PDFArray) for (let i = 0; i < c.size(); i++) add(c.lookup(i))
    else add(c)
    const xo = p.node.Resources()?.lookup(PDFName.of('XObject'))
    if (xo instanceof PDFDict) for (const [, ref] of xo.entries()) add(doc.context.lookup(ref))
  }
  return out
}

/** Bezier segments drawn: SVG glyph outlines and diagram shapes; plain text draws none. */
const curves = (content: string) => (content.match(/ c\n/g) ?? []).length

async function exportBoth(name: string, info: { outputPath: (...p: string[]) => string }) {
  const { file, out, config } = setup(info.outputPath(), name)
  run = await launch({ file, config })
  const base = name.replace(/\.md$/, '')
  await clickMenu(run.app, 'export-html')
  const html = await eventually(() => {
    const t = readFileSync(join(out, base + '.html'), 'utf8')
    if (!t.includes('</html>')) throw new Error('unfertig')
    return t
  })
  await clickMenu(run.app, 'export-pdf')
  const pdfPath = join(out, base + '.pdf')
  await eventually(async () => PDFDocument.load(readFileSync(pdfPath)))
  return { html, pdf: readFileSync(pdfPath) }
}

test('Diagrams in the window: mermaid, sequence, flow as SVG, errors readable', async ({}, info) => {
  const { file, config } = setup(info.outputPath(), '06-diagrams.md')
  run = await launch({ file, config })
  const res = await run.page.evaluate(() =>
    window.blattwerkExportRender!({
      math: [],
      diagrams: [
        { lang: 'mermaid', code: 'graph TD\n  A --> B' },
        { lang: 'sequence', code: 'A->B: hallo' },
        { lang: 'flow', code: 'st=>start: Start\ne=>end: Ende\nst->e' },
        { lang: 'mermaid', code: 'graph TD\n  A --> ' },
      ],
    }),
  )
  const [m, s, f, bad] = res.diagrams
  expect('svg' in m && m.svg).toMatch(/^<svg[^>]*id="mermaidChart\d+"/)
  expect('svg' in s && s.svg).toContain('<svg')
  expect('svg' in s && s.svg).toContain('hallo')
  expect('svg' in f && f.svg).toContain('Ende')
  expect('error' in bad && bad.error.length).toBeGreaterThan(0)
  // nothing left behind in the measuring area
  expect(await run.page.locator('#mermaid-canvas > *').count()).toBe(0)
})

test('Export 06-diagrams: SVG instead of diagram source in HTML and PDF', async ({}, info) => {
  const { html, pdf } = await exportBoth('06-diagrams.md', info)
  expect(html.match(/<div class="md-diagram" lang="mermaid"><svg/g)?.length).toBe(3)
  expect(html).toContain('<div class="md-diagram" lang="sequence"><svg')
  expect(html).toContain('<div class="md-diagram" lang="flow"><svg')
  expect(html).not.toContain('sequenceDiagram') // mermaid source gone
  expect(html).toContain('<pre class="md-fences mock-cm" lang="mermaid"') // the broken one stays code
  expect(curves(await contentStreams(pdf))).toBeGreaterThan(20)
})

test('Export 05-math: SVG paths instead of TeX source in HTML and PDF', async ({}, info) => {
  const { html, pdf } = await exportBoth('05-math.md', info)
  expect(html).toContain('<mjx-container')
  // visible text only: MathJax keeps the TeX in data-latex attributes of the SVG
  const text = html.replace(/<style[\s\S]*?<\/style>/g, '').replace(/<[^>]*>/g, '')
  expect(text).not.toContain('\\int_0^1')
  expect(text).not.toContain('\\begin{aligned}')
  expect(text).not.toContain('\\begin{pmatrix}')
  expect(text).not.toContain('a + b') // \(a + b\) is a formula too
  // formula glyphs are drawn as paths
  expect(curves(await contentStreams(pdf))).toBeGreaterThan(100)
})

/** The SVG of each diagram block in an exported HTML, by language. */
const diagramSvgs = (html: string) =>
  [...html.matchAll(/<div class="md-diagram" lang="(\w+)">(<svg[\s\S]*?<\/svg>)<\/div>/g)].map((m) => ({ lang: m[1], svg: m[2] }))

test('Export in the own theme: diagrams in pastels, library defaults without styles', async ({}, info) => {
  const { file, out, config } = setup(info.outputPath(), '06-diagrams.md', 'blattwerk')
  run = await launch({ file, config })
  const htmlPath = join(out, '06-diagrams.html')
  const exportHtml = async (id: string) => {
    rmSync(htmlPath, { force: true })
    await clickMenu(run!.app, id)
    return eventually(() => {
      const t = readFileSync(htmlPath, 'utf8')
      if (!t.includes('</html>')) throw new Error('unfertig')
      return diagramSvgs(t)
    })
  }

  const own = await exportHtml('export-html')
  const mermaid = own.filter((d) => d.lang === 'mermaid')
  expect(mermaid.length).toBe(3)
  for (const d of mermaid) expect(d.svg).toMatch(/#b99ae0|#c9b3ea|#f4b6d6/i) // flieder/rosa from --mermaid-var-*
  expect(mermaid[0].svg).not.toMatch(/#ECECFF/i) // mermaid's default node colour
  const seq = own.find((d) => d.lang === 'sequence')!.svg
  expect(seq).toContain('stroke="#8d73b8"')
  expect(seq).toContain('fill="#fdfbfe"')
  expect(seq).toContain('Inter')
  expect(seq).not.toContain('#000000')
  expect(seq).not.toContain('Andale')
  const flow = own.find((d) => d.lang === 'flow')!.svg
  expect(flow).toContain('fill="#fbe3f0"') // start/end in rosa
  expect(flow).toContain('stroke="#8d73b8"')
  expect(flow).toContain('Inter')
  expect(flow).not.toContain('#000000')

  // without styles: the libraries' defaults, as with third-party themes
  const plain = await exportHtml('export-html-plain')
  expect(plain.find((d) => d.lang === 'mermaid')!.svg).toMatch(/#ECECFF/i)
  expect(plain.find((d) => d.lang === 'sequence')!.svg).toContain('#000000')
  expect(plain.find((d) => d.lang === 'flow')!.svg).not.toContain('#fbe3f0')
})
