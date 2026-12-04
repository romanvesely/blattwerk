// @vitest-environment jsdom
// Auto-pair, smart punctuation and the whitespace display.
import { describe, it, expect, afterEach } from 'vitest'
import { TextSelection } from 'prosemirror-state'
import { createEditor, cursorAt, type Editor } from '../src/editor/editor'
import { applyPrefs } from '../src/editor/nodes/options'
import { DEFAULT_PREFS, type Prefs } from '../src/prefs/schema'
import { dashRun, quotePair, smartQuote } from '../src/editor/smart'

function setup(src = ''): Editor {
  document.body.innerHTML = '<content><div id="write"></div></content>'
  const ed = createEditor(document.getElementById('write')!, src)
  const last = ed.view.state.doc.lastChild!
  if (last.type.name !== 'paragraph') ed.view.dispatch(ed.view.state.tr.insert(ed.view.state.doc.content.size, ed.view.state.schema.nodes.paragraph.create()))
  const end = ed.view.state.doc.content.size - 1
  ed.view.dispatch(ed.view.state.tr.setSelection(TextSelection.near(ed.view.state.doc.resolve(Math.max(end, 0)), -1)))
  return ed
}

const set = (editor: Partial<Prefs['editor']>, markdown: Partial<Prefs['markdown']> = {}) =>
  applyPrefs({ editor: { ...DEFAULT_PREFS.editor, ...editor }, markdown: { ...DEFAULT_PREFS.markdown, ...markdown } })

afterEach(() => set({}))

const type = (ed: Editor, text: string) => {
  for (const ch of text) {
    const { from, to } = ed.view.state.selection
    const handled = ed.view.someProp('handleTextInput', (f) => f(ed.view, from, to, ch, () => ed.view.state.tr.insertText(ch, from, to)))
    if (!handled) ed.view.dispatch(ed.view.state.tr.insertText(ch, from, to))
  }
}

const key = (ed: Editor, k: string) => {
  const ev = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true })
  if (ed.view.someProp('handleKeyDown', (f) => f(ed.view, ev))) return
  if (k === 'Backspace') {
    const { from } = ed.view.state.selection
    ed.view.dispatch(ed.view.state.tr.delete(from - 1, from))
  }
}

const typed = (text: string, src = '') => {
  const ed = setup(src)
  type(ed, text)
  // a file ending in front matter keeps its blank line end
  return ed.markdown().replace(/\n+$/, '')
}

describe('Auto-pair brackets and quotes', () => {
  it('closes brackets and overtypes the closing character', () => {
    expect(typed('(klammer')).toBe('(klammer)')
    expect(typed('(a) [b] {c}')).toBe('(a) [b] {c}')
    expect(typed('ein [Link](https://example.org) hier')).toBe('ein [Link](https://example.org) hier')
    expect(typed('((a))')).toBe('((a))')
  })

  it('quotes: paired, not after letters', () => {
    expect(typed('"zitat')).toBe('"zitat"')
    expect(typed('"zitat" und')).toBe('"zitat" und')
    expect(typed("don't")).toBe("don't")
    expect(typed("'a'")).toBe("'a'")
  })

  it('no pair before a word and after a backslash', () => {
    const ed = setup('abc')
    ed.view.dispatch(ed.view.state.tr.setSelection(TextSelection.create(ed.view.state.doc, 1)))
    type(ed, '(')
    expect(ed.markdown()).toBe('(abc')
    expect(typed('\\(x')).toBe('\\(x')
  })

  it('backspace in an empty pair deletes both', () => {
    const ed = setup()
    type(ed, '(')
    expect(ed.markdown()).toBe('()')
    key(ed, 'Backspace')
    expect(ed.markdown()).toBe('')
    type(ed, 'a"')
    key(ed, 'Backspace')
    expect(ed.markdown()).toBe('a')
  })

  it('wraps a selection', () => {
    const ed = setup('ein wort hier')
    cursorAt(ed.view, 'wort')
    const { from } = ed.view.state.selection
    ed.view.dispatch(ed.view.state.tr.setSelection(TextSelection.create(ed.view.state.doc, from, from + 4)))
    type(ed, '(')
    expect(ed.markdown()).toBe('ein (wort) hier')
    const sel = ed.view.state.selection
    expect(ed.view.state.doc.textBetween(sel.from, sel.to)).toBe('wort')
    type(ed, '"')
    expect(ed.markdown()).toBe('ein ("wort") hier')
  })

  it('off: nothing is added', () => {
    set({ autoPairBrackets: false })
    expect(typed('(klammer "a')).toBe('(klammer "a')
  })

  it('not in a code block (CodeMirror has its own)', () => {
    const ed = setup('```\nx\n```\n')
    const pos = 2
    const handled = ed.view.someProp('handleTextInput', (f) => f(ed.view, pos, pos, '(', () => ed.view.state.tr))
    expect(handled).toBeFalsy()
  })

  it('task: `- [ ] ` gives the marker without a doubled bracket', () => {
    expect(typed('- [ ] offen')).toBe('- [ ] offen')
  })
})

describe('Auto-pair Markdown characters', () => {
  it('off by default: an asterisk stays alone', () => {
    expect(typed('*stern')).toBe('*stern')
  })

  it('on: asterisk, underscore, backtick pair up; doubled gives bold', () => {
    set({ autoPairMarkdown: true })
    expect(typed('*stern')).toBe('*stern*')
    expect(typed('**fett** und')).toBe('**fett** und')
    expect(typed('`code` x')).toBe('`code` x')
    expect(typed('snake_case')).toBe('snake_case')
  })

  it('on: `* ` still becomes a list, ``` stays a fence', () => {
    set({ autoPairMarkdown: true })
    expect(typed('* punkt')).toBe('* punkt')
    expect(typed('```')).toBe('```')
  })

  it('~ = $ ^ only around a selection', () => {
    set({ autoPairMarkdown: true })
    expect(typed('~x')).toBe('~x')
    const ed = setup('a b')
    ed.view.dispatch(ed.view.state.tr.setSelection(TextSelection.create(ed.view.state.doc, 3, 4)))
    type(ed, '=')
    expect(ed.markdown()).toBe('a =b=')
    key(ed, 'Backspace')
  })
})

describe('Smart Punctuation', () => {
  const de = '---\nlang: de-DE\n---\n\n'

  it('quotePair per language', () => {
    expect(quotePair('de-DE')).toEqual({ double: ['„', '“'], single: ['‚', '‘'] })
    expect(quotePair('de')).toEqual({ double: ['„', '“'], single: ['‚', '‘'] })
    expect(quotePair('en-US')).toEqual({ double: ['“', '”'], single: ['‘', '’'] })
    expect(quotePair('dev')).toEqual({ double: ['“', '”'], single: ['‘', '’'] })
  })

  it('smartQuote: opening after a space, apostrophe after letters, German ‘ closes', () => {
    const q = quotePair('de')
    expect(smartQuote('"', 'a ', 'b', q)).toEqual({ char: '„', open: true })
    expect(smartQuote('"', 'a b', ' ', q)).toEqual({ char: '“', open: false })
    expect(smartQuote("'", 'geht', 's', q).char).toBe('’')
    expect(smartQuote("'", '‚zitat', ' ', q).char).toBe('‘')
  })

  it('dashRun: not at the line start, in tables, HTML comments, after a backslash', () => {
    expect(dashRun('a --', ' ')).toBe(2)
    expect(dashRun('a ---', 'b')).toBe(3)
    expect(dashRun('--', ' ')).toBe(0)
    expect(dashRun('x\n---', ' ')).toBe(0)
    expect(dashRun('|---', '|')).toBe(0)
    expect(dashRun('| a |--', ' ')).toBe(0)
    expect(dashRun('<!--', ' ')).toBe(0)
    expect(dashRun('a --', '>')).toBe(0)
    expect(dashRun('a \\--', ' ')).toBe(0)
    expect(dashRun('a ----', ' ')).toBe(0)
  })

  it('off by default: quotes and dashes stay ASCII', () => {
    expect(typed('"Zitat" -- und ... ende')).toBe('"Zitat" -- und ... ende')
  })

  it('while typing, German from YAML: „…“, – and …', () => {
    set({}, { smartQuotes: 'typing', smartDashes: 'en-em' })
    expect(typed('"Zitat" -- und ... ende', de)).toBe(de + '„Zitat“ – und … ende')
    expect(typed("'zitat' geht's", de)).toBe(de + '‚zitat‘ geht’s')
    expect(typed('a --- b', de)).toBe(de + 'a — b')
  })

  it('while typing, English (system language) and dash mode em', () => {
    set({}, { smartQuotes: 'typing', smartDashes: 'em' })
    expect(typed('"a" -- b --- c')).toBe('“a” — b — c')
    expect(typed("don't")).toBe('don’t')
  })

  it('while typing without auto-pair', () => {
    set({ autoPairBrackets: false }, { smartQuotes: 'typing' })
    expect(typed('"a" b', de)).toBe(de + '„a“ b')
  })

  it('exceptions while typing: backslash, code, math, link target, HTML, line start', () => {
    set({}, { smartQuotes: 'typing', smartDashes: 'en-em' })
    expect(typed('\\"a\\" x')).toBe('\\"a\\" x')
    expect(typed('`"x" -- y` z')).toBe('`"x" -- y` z')
    expect(typed('\\("a" -- b\\) z')).toBe('\\("a" -- b\\) z')
    expect(typed('[a](u "t") x')).toBe('[a](u "t") x')
    expect(typed('<a title="x"> y')).toBe('<a title="x"> y</a>') // the closing tag is added
    expect(typed('a \\-- b')).toBe('a \\-- b')
    expect(typed('-- x')).toBe('-- x')
  })

  it('while typing: `---` + Enter stays a rule', () => {
    set({}, { smartQuotes: 'typing', smartDashes: 'en-em' })
    const ed = setup('a\n\nb')
    cursorAt(ed.view, 'b', 1)
    type(ed, '---')
    expect(ed.markdown()).toBe('a\n\nb---')
  })

  it('not in the YAML front matter', () => {
    set({}, { smartQuotes: 'typing' })
    const ed = setup('---\nx: 1\n---\n\ntext')
    const handled = ed.view.someProp('handleTextInput', (f) => f(ed.view, 2, 2, '"', () => ed.view.state.tr))
    expect(handled).toBeFalsy()
  })

  it('only in the display: ASCII is saved, typographic is shown', () => {
    set({}, { smartQuotes: 'display', smartDashes: 'en-em' })
    const src = de + '"Zitat" -- und ... ende `"x"` [a](u "t")\n\nzweiter'
    const ed = setup(src)
    expect(ed.markdown()).toBe(src)
    const p = ed.view.dom.querySelector('p')!
    expect([...p.querySelectorAll('.md-smart')].map((e) => e.textContent)).toEqual(['„', '“', '–', '…'])
    expect(p.querySelectorAll('.md-smart-src.md-hidden').length).toBe(4)
    // the cursor at a character shows it as typed
    cursorAt(ed.view, 'Zitat')
    expect([...p.querySelectorAll('.md-smart')].map((e) => e.textContent)).toEqual(['“', '–', '…'])
  })

  it('only in the display: a backslash prevents it', () => {
    set({}, { smartQuotes: 'display' })
    const ed = setup('a \\"b\\" c\n\nz')
    expect(ed.view.dom.querySelectorAll('.md-smart').length).toBe(0)
  })

  it('dashes without quotes: only in the display', () => {
    set({}, { smartDashes: 'en-em' })
    expect(typed('a -- b')).toBe('a -- b')
    const ed = setup('a -- b "c"\n\nz')
    expect([...ed.view.dom.querySelectorAll('.md-smart')].map((e) => e.textContent)).toEqual(['–'])
  })
})

describe('Whitespace while writing', () => {
  it('collapse sets the class on #write, bytes stay', () => {
    const src = 'a  b\nc'
    const ed = setup(src)
    expect(ed.view.dom.classList.contains('bw-ws-collapse')).toBe(false)
    expect(set({}, { whitespaceWriting: 'collapse' })).toBe(true)
    ed.refresh()
    expect(ed.view.dom.classList.contains('bw-ws-collapse')).toBe(true)
    expect(ed.markdown()).toBe(src)
    set({})
    ed.refresh()
    expect(ed.view.dom.classList.contains('bw-ws-collapse')).toBe(false)
  })
})
