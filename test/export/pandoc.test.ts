import { describe, it, expect, beforeAll } from 'vitest'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { exportArgs, findPandoc, importArgs, PandocMissing, splitArgs } from '../../src/main/export/pandoc'
import { DEFAULT_ENTRIES, DEFAULT_SETTINGS, TEMPLATES, type ExportEntry } from '../../src/main/export/settings'
import { runExport } from '../../src/main/export/exporter'
import { importFile } from '../../src/main/export/import'

const entry = (id: string): ExportEntry => structuredClone([...DEFAULT_ENTRIES, ...TEMPLATES].find((e) => e.id === id)!)
const ctx = { output: '/aus/text.x', resourcePath: '/doc', hasTitle: true, title: 'text' }

describe('Pandoc arguments', () => {
  it('docx with reference document', () => {
    expect(exportArgs({ ...entry('docx'), referenceDoc: '/v/ref.docx' }, ctx)).toEqual([
      '-f', 'markdown', '-t', 'docx', '--reference-doc=/v/ref.docx', '--resource-path=/doc', '-o', '/aus/text.x',
    ])
  })
  it('odt, rtf, latex, mediawiki, rst, textile, opml', () => {
    expect(exportArgs(entry('odt'), ctx).slice(0, 4)).toEqual(['-f', 'markdown', '-t', 'odt'])
    expect(exportArgs(entry('rtf'), ctx)).toContain('-s')
    expect(exportArgs({ ...entry('latex'), template: '/v/t.tex' }, ctx)).toEqual([
      '-f', 'markdown', '-t', 'latex', '-s', '--template=/v/t.tex', '--resource-path=/doc', '-o', '/aus/text.x',
    ])
    for (const f of ['mediawiki', 'rst', 'textile', 'opml']) expect(exportArgs(entry(f), ctx).slice(2, 4)).toEqual(['-t', f])
  })
  it('epub: CSS, chapter level, cover, title fallback', () => {
    const args = exportArgs({ ...entry('epub'), css: '/v/e.css', chapterLevel: 2, cover: '/v/c.png' }, { ...ctx, hasTitle: false })
    expect(args).toEqual([
      '-f', 'markdown', '-t', 'epub3', '--css=/v/e.css', '--epub-chapter-level=2', '--epub-cover-image=/v/c.png',
      '--metadata=title:text', '--resource-path=/doc', '-o', '/aus/text.x',
    ])
  })
  it('PDF through LaTeX with a choice of engine', () => {
    expect(exportArgs({ ...entry('pdf-latex'), pdfEngine: 'lualatex' }, ctx)).toEqual([
      '-f', 'markdown', '--pdf-engine=lualatex', '--resource-path=/doc', '-o', '/aus/text.x',
    ])
  })
  it('free format with extra arguments', () => {
    const e = { ...entry('pandoc'), format: 'asciidoc', extraArgs: `--toc --metadata "title=Mit Leer" 'a b'` }
    expect(exportArgs(e, { ...ctx, resourcePath: null })).toEqual(['-f', 'markdown', '-t', 'asciidoc', '--toc', '--metadata', 'title=Mit Leer', 'a b', '-o', '/aus/text.x'])
  })
  it('splitArgs', () => {
    expect(splitArgs(`a  "b c" d\\ e '' "x\\"y"`)).toEqual(['a', 'b c', 'd e', '', 'x"y'])
  })
  it('Import by extension', () => {
    expect(importArgs('/q/brief.docx')).toEqual(['-f', 'docx', '-t', 'markdown-simple_tables-multiline_tables-grid_tables+pipe_tables', '--wrap=none', '--extract-media=brief.assets', '/q/brief.docx'])
    const from = (f: string) => importArgs(f)[1]
    expect(['a.tex', 'a.ltx', 'a.latex', 'a.rst', 'a.org', 'a.wiki', 'a.textile', 'a.opml', 'a.epub', 'a.rtf'].map(from)).toEqual([
      'latex', 'latex', 'latex', 'rst', 'org', 'mediawiki', 'textile', 'opml', 'epub', 'rtf',
    ])
    expect(() => importArgs('/q/a.xyz')).toThrow(/not supported/)
  })
})

// the fake Pandoc is a shell script; Windows starts only real programs (pandoc.exe) without a shell
const posixOnly = process.platform === 'win32'

describe('with a fake Pandoc', () => {
  let dir: string
  let fake: string
  beforeAll(() => {
    mkdirSync(join(__dirname, '../../test-results'), { recursive: true })
    dir = mkdtempSync(join(__dirname, '../../test-results/pandoc-'))
    fake = join(dir, 'pandoc')
    writeFileSync(
      fake,
      `#!/bin/sh
d="$(dirname "$0")"
if [ "$1" = "--version" ]; then echo "pandoc 3.1.11"; exit 0; fi
for a in "$@"; do printf '%s\\n' "$a"; done > "$d/aufruf.log"
cat > "$d/eingabe.md"
pwd > "$d/ordner.log"
out=""; prev=""
for a in "$@"; do [ "$prev" = "-o" ] && out="$a"; prev="$a"; done
if [ -n "$out" ]; then echo fertig > "$out"; else echo "# Importiert"; fi
`,
    )
    chmodSync(fake, 0o755)
  })

  it('missing Pandoc: a clear message pointing to the path setting', async () => {
    expect(findPandoc('', '/gibt/es/nicht')).toBeNull()
    expect(findPandoc(join(dir, 'fehlt'))).toBeNull()
    const err = new PandocMissing('')
    expect(err.message).toMatch(/^Pandoc not found/)
    expect(err.message).toMatch(/Pandoc Path/)
    await expect(
      runExport({ entry: entry('docx'), source: '# a', docPath: null, outputPath: join(dir, 'x.docx'), settings: { ...DEFAULT_SETTINGS, pandocPath: join(dir, 'fehlt') }, sheets: () => null }),
    ).rejects.toThrow(/Pandoc not found/)
  })

  it('Windows looks for pandoc.exe in PATH', () => {
    const bin = mkdtempSync(join(dir, 'bin-'))
    writeFileSync(join(bin, 'pandoc.exe'), '')
    chmodSync(join(bin, 'pandoc.exe'), 0o755)
    expect(findPandoc('', bin, 'win32')).toBe(join(bin, 'pandoc.exe'))
    expect(findPandoc('', bin, 'linux')).toBeNull()
  })

  it.skipIf(posixOnly)('export: correct arguments, Markdown through stdin, working folder = document folder', async () => {
    const doc = join(dir, 'brief.md')
    writeFileSync(doc, 'alt')
    const out = join(dir, 'aus', 'brief.docx')
    const source = '---\ntitle: Brief\n---\n# Hallo\n'
    const r = await runExport({
      entry: { ...entry('docx'), referenceDoc: '/v/ref.docx' }, source, docPath: doc, outputPath: out,
      settings: { ...DEFAULT_SETTINGS, pandocPath: fake }, sheets: () => null,
    })
    expect(r.outputPath).toBe(out)
    expect(readFileSync(out, 'utf8')).toBe('fertig\n')
    expect(readFileSync(join(dir, 'aufruf.log'), 'utf8').trim().split('\n')).toEqual([
      '-f', 'markdown', '-t', 'docx', '--reference-doc=/v/ref.docx', `--resource-path=${dir}`, '-o', out,
    ])
    expect(readFileSync(join(dir, 'eingabe.md'), 'utf8')).toBe(source)
    expect(readFileSync(join(dir, 'ordner.log'), 'utf8').trim()).toBe(dir)
  })

  it.skipIf(posixOnly)('YAML overrides change Pandoc options, but no programs', async () => {
    const source = '---\nexport:\n  epub: { chapterLevel: 3 }\n  pdfEngine: /bin/boese\n  extraArgs: --lua-filter=x.lua\n---\n# a\n'
    await runExport({
      entry: entry('epub'), source, docPath: null, outputPath: join(dir, 'b.epub'),
      settings: { ...DEFAULT_SETTINGS, pandocPath: fake }, sheets: () => null,
    })
    const log = readFileSync(join(dir, 'aufruf.log'), 'utf8')
    expect(log).toContain('--epub-chapter-level=3')
    expect(log).toContain('--metadata=title:Untitled')
    expect(log).not.toContain('lua')
  })

  it.skipIf(posixOnly)('import: Pandoc writes Markdown, the file lands next to the source', async () => {
    const src = join(dir, 'Bericht.docx')
    writeFileSync(src, 'x')
    const r = await importFile(src, fake)
    expect(r).toBe(join(dir, 'Bericht.md'))
    expect(readFileSync(r, 'utf8')).toBe('# Importiert\n')
    expect(readFileSync(join(dir, 'ordner.log'), 'utf8').trim()).toBe(dir)
    // second import does not overwrite
    const r2 = await importFile(src, fake)
    expect(r2).toBe(join(dir, 'Bericht (2).md'))
    expect(existsSync(r)).toBe(true)
  })

  it('Import without Pandoc', async () => {
    await expect(importFile(join(dir, 'Bericht.docx'), join(dir, 'fehlt'))).rejects.toThrow(/Pandoc not found/)
  })
})
