import { describe, it, expect } from 'vitest'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { renderMarkdown } from '../../src/main/export/markdown'
import { buildHtml, outlineHtml } from '../../src/main/export/html'
import { inlineCss, sheetFiles } from '../../src/main/export/css'
import { exportVars, expandVars, yamlVars } from '../../src/main/export/variables'

const scratch = () => mkdtempSync(join(__dirname, '../../test-results/export-'))
mkdirSync(join(__dirname, '../../test-results'), { recursive: true })

describe('Variables', () => {
  const meta = { title: 'Blossoms', author: 'Ich', tags: ['rosa', 'lila'], datum: new Date(2026, 11, 3), tief: { x: 1 } }
  it('YAML scalars and lists, no objects', () => {
    expect(yamlVars(meta)).toEqual({ title: 'Blossoms', author: 'Ich', tags: 'rosa, lila', datum: '2026-12-03' })
  })
  it('fixed names and YAML keys', () => {
    const v = exportVars({ meta, title: 'X', currentPath: '/a/b/text.md', outputPath: '/c/text.pdf', now: new Date(2026, 0, 9) })
    expect(v).toMatchObject({
      title: 'Blossoms', author: 'Ich', today: '2026-01-09', currentPath: '/a/b/text.md', currentFolder: '/a/b',
      outputPath: '/c/text.pdf', outputFolder: '/c', currentFileName: 'text', tags: 'rosa, lila',
    })
  })
  it('title without YAML from the document, unknown names stay', () => {
    const v = exportVars({ meta: {}, title: 'Kopf', currentPath: null })
    expect(expandVars('${title} – ${author}|${nix} ${ today }', v)).toBe(`Kopf – |\${nix} ${v.today}`)
  })
  it('values can be transformed when inserted', () => {
    expect(expandVars('<b>${title}</b>', { title: 'a<b' }, (s) => s.replace('<', '&lt;'))).toBe('<b>a&lt;b</b>')
  })
})

describe('CSS for the export', () => {
  it('local @import and url() are embedded, @include-when-export becomes @import', () => {
    const dir = scratch()
    mkdirSync(join(dir, 't'))
    writeFileSync(join(dir, 't', 'font.woff2'), Buffer.from([1, 2, 3]))
    writeFileSync(join(dir, 't', 'teil.css'), '@import url(https://fonts.example/b.css);\nh1 { color: red; }\n')
    writeFileSync(
      join(dir, 'thema.css'),
      '@include-when-export url(https://fonts.example/a.css);\n@import "t/teil.css";\n@font-face { src: url(t/font.woff2); }\nbody { background: url("fehlt.png"); }\n',
    )
    const css = inlineCss(join(dir, 'thema.css'))
    expect(css.startsWith('@import url(https://fonts.example/a.css);\n@import url(https://fonts.example/b.css);')).toBe(true)
    expect(css).toContain('h1 { color: red; }')
    expect(css).toContain('url("data:font/woff2;base64,AQID")')
    expect(css).toContain('url("fehlt.png")')
  })

  it('loading order: base style, theme, base.user.css, {theme}.user.css', () => {
    const dir = scratch()
    for (const f of ['base.css', 'rosa.css', 'base.user.css', 'rosa.user.css']) writeFileSync(join(dir, f), `/* ${f} */`)
    const files = sheetFiles(join(dir, 'base.css'), { user: dir }, { name: 'rosa', label: 'Rosa', source: 'user' })
    const html = buildHtml(renderMarkdown('# A\n'), { sheets: files })
    const order = ['base.css', 'export_css', 'rosa.css', 'base.user.css', 'rosa.user.css'].map((s) => html.indexOf(s))
    expect(order.every((n, i) => n > 0 && (i === 0 || n > order[i - 1]))).toBe(true)
  })
})

describe('HTML document', () => {
  const doc = renderMarkdown('---\ntitle: T & U\nauthor: Ich\n---\n# A\n\n## B\n\n### C\n\n## D\n\n# E\n')
  it('without styles: no CSS, no #write', () => {
    const html = buildHtml(doc, { sheets: null })
    expect(html).toContain('<title>T &amp; U</title>')
    expect(html).not.toContain('<style')
    expect(html).not.toContain('id="write"')
    expect(html).toContain('<h1 id="a">A</h1>')
  })
  it('with theme: #write, outline, extras, variables as meta', () => {
    const dir = scratch()
    writeFileSync(join(dir, 'base.css'), 'b{}')
    const html = buildHtml(doc, {
      sheets: { base: join(dir, 'base.css'), theme: null, baseUser: null, themeUser: null },
      outline: true,
      headExtra: '<script src="kopf.js"></script>',
      bodyExtra: '<footer>Foot</footer>',
      meta: true,
    })
    expect(html).toContain('<body class="typora-export typora-export-show-outline">')
    expect(html).toContain('<div id="write">\n<h1 id="a">A</h1>')
    expect(html).toContain('<meta name="author" content="Ich">')
    expect(html.indexOf('<script src="kopf.js"></script>')).toBeLessThan(html.indexOf('</head>'))
    expect(html.indexOf('<footer>Foot</footer>')).toBeGreaterThan(html.indexOf('<div id="write">'))
    expect(html).toContain('class="typora-export-sidebar"')
  })
  it('the outline is nested correctly', () => {
    expect(outlineHtml(doc.headings).replace(/<li class="[^"]*"><div class="outline-item"><a class="outline-label" href="#(\w)">\w<\/a><\/div>/g, '[$1')).toBe(
      '<ul>[a<ul>[b<ul>[c</li></ul></li>[d</li></ul></li>[e</li></ul>',
    )
  })
})
