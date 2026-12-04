// @vitest-environment jsdom
// Inline extensions in the editor: ^sup^, ~sub~, ==mark== by setting, bare
// addresses as links, inline HTML drawn live and the closing tag added while typing.
import { describe, it, expect, afterEach } from 'vitest'
import MarkdownIt from 'markdown-it'
import sub from 'markdown-it-sub'
import sup from 'markdown-it-sup'
import mark from 'markdown-it-mark'
import { createEditor, cursorAt, type Editor } from '../src/editor/editor'
import { parseInline } from '../src/editor/inline'
import { spansToTokens } from '../src/editor/inline-html'
import { applyPrefs } from '../src/editor/nodes/options'
import { DEFAULT_PREFS, type Prefs } from '../src/prefs/schema'
import { linkifyWww } from '../src/editor/linkify-www'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

function set(markdown: Partial<Prefs['markdown']>) {
  applyPrefs({ editor: { ...DEFAULT_PREFS.editor }, markdown: { ...DEFAULT_PREFS.markdown, ...markdown } })
}
afterEach(() => set({}))

function setup(src: string): { ed: Editor; write: HTMLElement } {
  document.body.innerHTML = '<content><div id="write"></div></content>'
  const write = document.getElementById('write')!
  return { ed: createEditor(write, src), write }
}

const kinds = (src: string) => {
  const out: string[] = []
  const walk = (spans: ReturnType<typeof parseInline>) => {
    for (const s of spans) {
      out.push(`${s.kind}:${src.slice(s.from, s.to)}`)
      walk(s.children)
    }
  }
  walk(parseInline(src))
  return out
}

/** Our spans rendered with markdown-it's renderer against a reference instance with the plugins. */
function diff(ref: InstanceType<typeof MarkdownIt>, src: string) {
  const html = ref.renderer.renderInline(spansToTokens(src, 0, src.length, parseInline(src), !!ref.options.linkify), ref.options, {})
  expect(html, src).toBe(ref.renderInline(src))
}

describe('Superscript, subscript, highlight', () => {
  it('off by default: stays text', () => {
    expect(kinds('x^2^ H~2~O ==m==')).toEqual([])
  })

  it('switched on: spans with markup', () => {
    set({ superscript: true, subscript: true, highlight: true })
    expect(kinds('x^2^ H~2~O ==m==')).toEqual(['sup:^2^', 'sub:~2~', 'mark:==m=='])
    expect(kinds('a^b c^')).toEqual([]) // blank inside
    expect(kinds('a^b\\ c^')).toEqual(['sup:^b\\ c^'])
    expect(kinds('~~weg~~ ~x~')).toEqual(['strike:~~weg~~', 'sub:~x~'])
    expect(kinds('==a **b**==')).toEqual(['mark:==a **b**==', 'strong:**b**'])
  })

  it('same HTML as markdown-it with sub/sup/mark', () => {
    set({ superscript: true, subscript: true, highlight: true, autoLinks: false })
    const ref = new MarkdownIt('commonmark').enable('strikethrough').use(sub).use(sup).use(mark)
    for (const c of [
      'x^2^', 'H~2~O', '19^te^', '==wichtig==', '==a==b==', '===x===', '==x', 'a ^ b ^', '^a b^', '~a~~b~~',
      '~~~x~~~', '==*a*==', '*==a==*', '^`x`^', '~[a](b)~', 'a^b\\ c^', '==a\n==b', '^^x^^', '~~x~', '=x=',
    ])
      diff(ref, c)
  })

  it('display: sup, sub, mark in span.md-pair-s, markup at the cursor', () => {
    set({ superscript: true, subscript: true, highlight: true })
    const { write, ed } = setup('x^2^ H~2~O ==m==\n\nz')
    const p = write.querySelector('p')!
    expect(p.querySelector('.md-pair-s > sup')?.textContent).toBe('2')
    expect(p.querySelector('.md-pair-s > sub')?.textContent).toBe('2')
    expect(p.querySelector('.md-pair-s > mark')?.textContent).toBe('m')
    cursorAt(ed.view, 'z')
    expect([...p.querySelectorAll('.md-meta')].every((m) => m.classList.contains('md-hidden'))).toBe(true)
    cursorAt(ed.view, '2^', 0)
    expect(p.querySelector('.md-expand > sup')).not.toBeNull()
  })

  it('switching without a restart rebuilds, bytes stay', () => {
    const src = 'x^2^ und ==m==\n'
    const { write, ed } = setup(src)
    expect(write.querySelector('sup')).toBeNull()
    set({ superscript: true, highlight: true })
    ed.refresh()
    expect(write.querySelector('sup')).not.toBeNull()
    expect(write.querySelector('mark')).not.toBeNull()
    expect(ed.markdown()).toBe(src)
  })
})

describe('Auto links', () => {
  it('addresses without brackets become links, can be switched off', () => {
    expect(kinds('siehe www.example.org und https://example.org/x')).toEqual(['url:www.example.org', 'url:https://example.org/x'])
    const s = parseInline('www.example.org')[0]
    expect(s.href).toBe('http://www.example.org')
    set({ autoLinks: false })
    expect(kinds('siehe www.example.org')).toEqual([])
  })

  it('not in code, links, HTML a; but in emphasis', () => {
    expect(kinds('`https://a.de` [x](https://b.de) <a href="y">https://c.de</a>').filter((k) => k.startsWith('url'))).toEqual([])
    expect(kinds('**https://a.de**')).toEqual(['strong:**https://a.de**', 'url:https://a.de'])
  })

  it('same HTML as markdown-it with linkify', () => {
    const ref = new MarkdownIt('commonmark', { linkify: true }).enable(['strikethrough', 'linkify'])
    linkifyWww(ref)
    for (const c of [
      'siehe www.example.org und https://example.org/x', 'mail a@b.de', '*https://a.de*', 'x https://a.de/(b) y',
      'www.a.de.', '(www.a.de/x)', 'datei.md und index.html', 'awww.a.de',
    ])
      diff(ref, c)
  })

  it('display: span.md-link > a.md-url[href]', () => {
    const { write } = setup('siehe https://example.org/x hier')
    const a = write.querySelector('span.md-link > a.md-url') as HTMLAnchorElement
    expect(a.getAttribute('href')).toBe('https://example.org/x')
    expect(a.textContent).toBe('https://example.org/x')
  })
})

describe('Inline HTML live', () => {
  it('kbd, span with style, tags hidden outside the cursor', () => {
    const { write, ed } = setup('Taste <kbd>Strg</kbd> und <span style="color: #c8a2c8" onclick="x()">Spanne</span>\n\nz')
    cursorAt(ed.view, 'z')
    // the wrapper repeats per text piece
    expect(write.querySelectorAll('span.md-html-inline > kbd').length).toBe(1)
    const kbd = write.querySelector('span.md-html-inline > kbd')!
    expect(kbd.textContent).toBe('Strg')
    expect(kbd.querySelector('span.md-plain')).not.toBeNull()
    const span = write.querySelector('span.md-html-inline > span[style]') as HTMLElement
    expect(span.style.color).not.toBe('')
    expect(span.hasAttribute('onclick')).toBe(false)
    const metas = write.querySelectorAll('span.md-html-inline > .md-meta.md-raw-inline')
    expect(metas.length).toBe(4)
    expect([...metas].every((m) => m.classList.contains('md-hidden'))).toBe(true)
    cursorAt(ed.view, 'Strg', 1)
    expect(write.querySelector('span.md-html-inline.md-expand > .md-meta.md-before:not(.md-hidden)')?.textContent).toBe('<kbd>')
    // with the cursor inside only the source, no element
    expect(write.querySelector('kbd')).toBeNull()
  })

  it('ruby with rt, nested; unknown tags stay source', () => {
    const { write, ed } = setup('<ruby>漢<rt>kan</rt></ruby> und <foo>x</foo>\n\nz')
    cursorAt(ed.view, 'z')
    expect(write.querySelector('ruby > span.md-html-inline > rt')?.textContent).toBe('kan')
    expect(write.querySelector('foo')).toBeNull()
  })

  it('entities: the character outside the cursor, source at the cursor', () => {
    const { write, ed } = setup('a &amp; b &copy;\n\nz')
    cursorAt(ed.view, 'z')
    const e = write.querySelectorAll('span.md-entity')
    expect([...e].map((x) => x.getAttribute('data-entity'))).toEqual(['&', '©'])
    expect(e[0].querySelector('.md-meta.md-hidden')?.textContent).toBe('&amp;')
    cursorAt(ed.view, '&amp;', 1)
    expect(write.querySelector('span.md-entity.md-expand')).not.toBeNull()
  })
})

describe('Closing tag while typing', () => {
  function typed(text: string, src = '') {
    const { ed } = setup(src)
    const v = ed.view
    if (src) cursorAt(v, src, src.length)
    for (const ch of text) {
      const { from, to } = v.state.selection
      if (!v.someProp('handleTextInput', (f) => f(v, from, to, ch, () => v.state.tr.insertText(ch, from, to)))) v.dispatch(v.state.tr.insertText(ch, from, to))
    }
    return { md: ed.markdown(), at: v.state.selection.from }
  }

  it('an opening tag gets its closing tag, cursor in between', () => {
    expect(typed('<kbd>').md).toBe('<kbd></kbd>')
    expect(typed('<kbd>Strg').md).toBe('<kbd>Strg</kbd>')
    expect(typed('<span style="color: red">x').md).toBe('<span style="color: red">x</span>')
  })

  it('a typed "</" jumps behind the added tag', () => {
    expect(typed('a <kbd>Strg</kbd> b').md).toBe('a <kbd>Strg</kbd>kbd> b')
  })

  it('not for empty, escaped or unknown tags and not in code', () => {
    expect(typed('<br>').md).toBe('<br>')
    expect(typed('<foo>').md).toBe('<foo>')
    expect(typed('\\<kbd>').md).toBe('\\<kbd>')
    expect(typed('<kbd/>').md).toBe('<kbd/>')
    const { ed } = setup('`ab`')
    cursorAt(ed.view, 'b')
    for (const ch of '<kbd>') {
      const v = ed.view
      const { from, to } = v.state.selection
      if (!v.someProp('handleTextInput', (f) => f(v, from, to, ch, () => v.state.tr.insertText(ch, from, to)))) v.dispatch(v.state.tr.insertText(ch, from, to))
    }
    expect(ed.markdown()).toBe('`a<kbd>b`')
  })
})

describe('Round trip with all extensions on', () => {
  it('the corpus stays byte for byte', () => {
    set({ superscript: true, subscript: true, highlight: true, autoLinks: true })
    const dir = join(import.meta.dirname, 'corpus')
    for (const f of readdirSync(dir).filter((x) => x.endsWith('.md'))) {
      const src = readFileSync(join(dir, f), 'utf8')
      const { ed } = setup(src)
      expect(ed.markdown(), f).toBe(src)
    }
  })
})
