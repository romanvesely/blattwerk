import { mathOptions, applyPrefs } from '../../src/editor/nodes/options'
import { describe, it, expect, afterEach } from 'vitest'
import { DEFAULT_PREFS, type Prefs } from '../../src/prefs/schema'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { collectRenderables, quoteChars, renderMarkdown, splitFrontMatter } from '../../src/main/export/markdown'

const CORPUS = join(__dirname, '../corpus')
const files = readdirSync(CORPUS).filter((f) => f.endsWith('.md'))

describe('HTML output per corpus file', () => {
  for (const f of files) {
    it(f, async () => {
      const r = renderMarkdown(readFileSync(join(CORPUS, f), 'utf8'))
      await expect(r.body).toMatchFileSnapshot(`__snapshots__/corpus/${f.replace(/\.md$/, '.html')}`)
    })
  }
})

const md = (m: Partial<Prefs['markdown']>) => applyPrefs({ editor: DEFAULT_PREFS.editor, markdown: { ...DEFAULT_PREFS.markdown, ...m } })

describe('Extensions', () => {
  afterEach(() => md({}))

  it('YAML is read, not written out', () => {
    const r = renderMarkdown('---\ntitle: Blossoms\nauthor: Ich\ntags: [a, b]\n---\n\n# Kopf\n')
    expect(r.meta).toEqual({ title: 'Blossoms', author: 'Ich', tags: ['a', 'b'] })
    expect(r.title).toBe('Blossoms')
    expect(r.body).not.toContain('author')
    expect(r.body).toContain('<h1 id="kopf">Kopf</h1>')
  })

  it('invalid YAML: empty, the block is still not written out', () => {
    const r = splitFrontMatter('---\n: [\n---\ntext\n')
    expect(r.meta).toEqual({})
    expect(r.body).toBe('text\n')
  })

  it('title without YAML from the first level 1 heading', () => {
    expect(renderMarkdown('## a\n\n# Haupt\n').title).toBe('Haupt')
  })

  it('[toc] lists all headings with anchors', () => {
    const r = renderMarkdown('[TOC]\n\n# Eins\n\n## Zwei!\n\n## Zwei\n')
    expect(r.body).toContain('<div class="md-toc"')
    expect(r.body).toContain('class="md-toc-item md-toc-h2" data-ref="zwei-1"><a class="md-toc-inner" href="#zwei-1">Zwei</a>')
    expect(r.headings.map((h) => h.id)).toEqual(['eins', 'zwei', 'zwei-1'])
  })

  it('$…$ stays text while inline math is off (default)', () => {
    expect(renderMarkdown('a $x^2$ b \\(y\\)').body).toBe('<p>a $x^2$ b <span class="math inline">$y$</span></p>\n')
  })

  it('math as TeX source in span.math, renderer replaceable', () => {
    const src = 'a $x^2$ b, 5 $ und 7 $ nicht\n\n$$\n\\frac{1}{2}\n$$\n\n```math\ny\n```\n'
    mathOptions.inlineDollar = true
    const r = renderMarkdown(src, { renderers: {} })
    expect(r.body).toContain('<span class="math inline">$x^2$</span>')
    expect(r.body).toContain('5 $ und 7 $ nicht')
    expect(r.body).toContain('<span class="math display">$$\n\\frac{1}{2}\n$$</span>')
    expect(r.body).toContain('<span class="math display">$$\ny\n$$</span>')
    const svg = renderMarkdown(src, { renderers: { math: (tex, d) => `<svg data-d="${d}">${tex}</svg>` } })
    expect(svg.body).toContain('<svg data-d="false">x^2</svg>')
    mathOptions.inlineDollar = false
  })

  it('Mermaid as a code block, diagram renderer replaceable', () => {
    const src = '```mermaid\ngraph TD\n```\n'
    expect(renderMarkdown(src).body).toContain('<pre class="md-fences mock-cm" lang="mermaid"')
    const r = renderMarkdown(src, { renderers: { diagram: (lang) => `<svg>${lang}</svg>` } })
    expect(r.body).toContain('<div class="md-diagram" lang="mermaid"><svg>mermaid</svg></div>')
  })

  it('footnotes, tasks, alerts, superscript/subscript/highlight', () => {
    md({ subscript: true, superscript: true, highlight: true })
    const r = renderMarkdown('a[^1] ==m== H~2~O x^2^\n\n- [x] fertig\n- [ ] offen\n\n> [!TIP]\n> Text\n\n[^1]: Foot.\n')
    expect(r.body).toContain('<sup class="md-footnote"><a href="#fn1" id="fnref1">1</a></sup>')
    expect(r.body).toContain('<div class="footnotes-area">')
    expect(r.body).toContain('<mark>m</mark> H<sub>2</sub>O x<sup>2</sup>')
    expect(r.body).toContain('<li class="md-task-list-item task-list-item task-list-done"><input type="checkbox" disabled checked>fertig')
    expect(r.body).toContain('<div class="md-alert md-alert-tip">')
    expect(r.body).not.toContain('[!TIP]')
  })

  it('image paths can be rewritten', () => {
    const r = renderMarkdown('![a](bilder/x.png) ![b](https://e.de/y.png)', { imageSrc: (s) => (s.startsWith('http') ? s : '../' + s) })
    expect(r.body).toContain('src="../bilder/x.png"')
    expect(r.body).toContain('src="https://e.de/y.png"')
  })
})

describe('Markdown settings in the export', () => {
  afterEach(() => md({}))

  it('superscript/subscript/highlight only when on', () => {
    const src = 'a ==m== H~2~O x^2^\n'
    expect(renderMarkdown(src).body).toBe('<p>a ==m== H~2~O x^2^</p>\n')
    md({ highlight: true })
    expect(renderMarkdown(src).body).toBe('<p>a <mark>m</mark> H~2~O x^2^</p>\n')
    md({ subscript: true, superscript: true })
    expect(renderMarkdown(src).body).toBe('<p>a ==m== H<sub>2</sub>O x<sup>2</sup></p>\n')
  })

  it('addresses as links only with auto links', () => {
    expect(renderMarkdown('siehe https://e.de/x').body).toContain('<a href="https://e.de/x">https://e.de/x</a>')
    md({ autoLinks: false })
    expect(renderMarkdown('siehe https://e.de/x').body).toBe('<p>siehe https://e.de/x</p>\n')
  })

  it('$…$ by setting, strict and loose', () => {
    const src = 'a $ x $ und $y$\n'
    expect(renderMarkdown(src).body).toBe('<p>a $ x $ und $y$</p>\n')
    md({ inlineMath: true })
    expect(renderMarkdown(src).body).toBe('<p>a $ x $ und <span class="math inline">$y$</span></p>\n')
    md({ inlineMath: true, legacyInlineMath: true })
    expect(renderMarkdown(src).body).toBe('<p>a <span class="math inline">$ x $</span> und <span class="math inline">$y$</span></p>\n')
  })

  it('```math, diagrams and alerts can be switched off, also when collecting', () => {
    const src = '```math\nx\n```\n\n```mermaid\ngraph TD\n```\n\n> [!NOTE]\n> T\n'
    const on = renderMarkdown(src, { renderers: { diagram: () => '<svg></svg>' } }).body
    expect(on).toContain('<div class="md-math-block"')
    expect(on).toContain('<div class="md-diagram" lang="mermaid">')
    expect(on).toContain('<div class="md-alert md-alert-note">')
    expect(collectRenderables(src)).toMatchObject({ math: [{ tex: 'x' }], diagrams: [{ lang: 'mermaid' }] })
    md({ codeMath: false, diagrams: false, alerts: false })
    const off = renderMarkdown(src, { renderers: { diagram: () => '<svg></svg>' } }).body
    expect(off).toContain('<pre class="md-fences mock-cm" lang="math"')
    expect(off).toContain('<pre class="md-fences mock-cm" lang="mermaid"')
    expect(off).toContain('<blockquote>\n<p>[!NOTE]\nT</p>')
    expect(collectRenderables(src)).toEqual({ math: [], diagrams: [] })
  })

  it('typographic quotes and dashes by language', () => {
    const src = 'Er sagt "ja" -- oder --- \'nein\' `a -- "b"`\n'
    expect(renderMarkdown(src, { lang: 'de-DE' }).body).toBe('<p>Er sagt &quot;ja&quot; -- oder --- \'nein\' <code>a -- &quot;b&quot;</code></p>\n')
    md({ smartQuotes: 'display', smartDashes: 'en-em' })
    expect(renderMarkdown(src, { lang: 'de-DE' }).body).toBe('<p>Er sagt „ja“ – oder — ‚nein‘ <code>a -- &quot;b&quot;</code></p>\n')
    expect(renderMarkdown(src, { lang: 'en' }).body).toBe('<p>Er sagt “ja” – oder — ‘nein’ <code>a -- &quot;b&quot;</code></p>\n')
    expect(renderMarkdown('---\nlang: de\n---\n"x"\n', { lang: 'en' }).body).toBe('<p>„x“</p>\n')
    md({ smartQuotes: 'typing', smartDashes: 'em' })
    expect(renderMarkdown('a -- b "c"', { lang: 'fr' }).body).toBe('<p>a — b “c”</p>\n')
    expect(quoteChars('de_AT')).toBe('„“‚‘')
  })
})
