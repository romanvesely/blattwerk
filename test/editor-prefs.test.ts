// @vitest-environment jsdom
// Editor and Markdown preferences take effect: code blocks, math, diagrams, alerts, styles of new text.
import { describe, it, expect, afterEach } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import type CodeMirror from 'codemirror'
import { createEditor, cursorAt, type Editor } from '../src/editor/editor'
import { applyPrefs } from '../src/editor/nodes/options'
import { dollarClose } from '../src/editor/nodes/math-rule'
import { texConfig } from '../src/editor/render/mathjax'
import { parse } from '../src/editor/parse'
import { serialize } from '../src/editor/serialize'
import { schema } from '../src/editor/schema'
import { DEFAULT_PREFS, type Prefs } from '../src/prefs/schema'

type Part = { editor?: Partial<Prefs['editor']>; markdown?: Partial<Prefs['markdown']> }
const set = (p: Part) =>
  applyPrefs({ editor: { ...DEFAULT_PREFS.editor, ...p.editor }, markdown: { ...DEFAULT_PREFS.markdown, ...p.markdown } })

afterEach(() => {
  set({})
  try {
    localStorage.clear()
  } catch {
    // none
  }
})

let write: HTMLElement
const make = (src: string) => {
  document.body.innerHTML = '<div id="write"></div>'
  write = document.getElementById('write')!
  return createEditor(write, src)
}
const key = (ed: Editor, k: string, mods: { ctrl?: boolean; shift?: boolean } = {}) => {
  const ev = new KeyboardEvent('keydown', { key: k, ctrlKey: !!mods.ctrl, shiftKey: !!mods.shift, bubbles: true, cancelable: true })
  return ed.view.someProp('handleKeyDown', (f) => f(ed.view, ev))
}
const type = (ed: Editor, text: string) => ed.view.dispatch(ed.view.state.tr.insertText(text))
type CM = CodeMirror.Editor
const cmOf = (pre: Element) => (pre.querySelector('.CodeMirror') as unknown as { CodeMirror: CM }).CodeMirror

/** Code view of the first fence, with its editor built. */
function firstCm(ed: Editor): CM {
  cursorAt(ed.view, 'x')
  return cmOf(write.querySelector('pre.md-fences')!)
}

describe('Code blocks', () => {
  it('Indentation: tab width, and Tab inserts spaces of that width', () => {
    set({ editor: { codeIndent: 2 } })
    const ed = make('```\nx\n```\n')
    const cm = firstCm(ed)
    expect(cm.getOption('tabSize')).toBe(2)
    expect(cm.getOption('indentUnit')).toBe(2)
    cm.setCursor({ line: 0, ch: 0 })
    cm.execCommand('insertSoftTab')
    ;(cm.getOption('extraKeys') as Record<string, (c: CM) => void>).Tab(cm)
    expect(cm.getValue()).toBe('    x')
    expect(ed.markdown()).toBe('```\n    x\n```\n')
  })

  it('Wrapping: on by default, can be switched off', () => {
    expect(DEFAULT_PREFS.editor.codeWrap).toBe(true)
    expect(firstCm(make('```\nx\n```\n')).getOption('lineWrapping')).toBe(true)
    set({ editor: { codeWrap: false } })
    expect(firstCm(make('```\nx\n```\n')).getOption('lineWrapping')).toBe(false)
  })

  it('Shift+Tab: outdent or auto-indent', () => {
    const run = (auto: boolean) => {
      set({ editor: { codeShiftTabIndent: auto } })
      const cm = firstCm(make('```\nx\n        y\n```\n'))
      cm.setCursor({ line: 1, ch: 8 })
      ;(cm.getOption('extraKeys') as Record<string, (c: CM) => void>)['Shift-Tab'](cm)
      return cm.getValue()
    }
    expect(run(false)).toBe('x\n    y')
    expect(run(true)).toBe('x\ny')
  })

  it('Line numbers also on blocks already open', () => {
    const ed = make('```\nx\n```\n\n```js\ny\n```\n')
    const cm = firstCm(ed)
    expect(cm.getOption('lineNumbers')).toBe(false)
    expect(set({ editor: { codeLineNumbers: true } })).toBe(true)
    ed.refresh()
    const pres = [...write.querySelectorAll('pre.md-fences')]
    expect(pres.every((p) => p.classList.contains('md-fences-with-lineno'))).toBe(true)
    expect(cmOf(pres[0]).getOption('lineNumbers')).toBe(true)
    expect(ed.markdown()).toBe('```\nx\n```\n\n```js\ny\n```\n')
    expect(ed.dirty()).toBe(false)
  })

  it('Default language when typing ``` and from the menu', () => {
    const viaMarkdown = () => {
      const ed = make('')
      type(ed, '```')
      key(ed, 'Enter')
      return ed.markdown().split('\n')[0]
    }
    const viaMenu = () => {
      const ed = make('')
      key(ed, 'k', { ctrl: true, shift: true })
      return ed.markdown().split('\n')[0]
    }
    expect(viaMarkdown()).toBe('```')
    set({ editor: { defaultCodeLanguage: 'python', defaultCodeLanguageWhen: 'both' } })
    expect(viaMarkdown()).toBe('```python')
    expect(viaMenu()).toBe('```python')
    set({ editor: { defaultCodeLanguage: 'python', defaultCodeLanguageWhen: 'menu' } })
    expect(viaMarkdown()).toBe('```')
    expect(viaMenu()).toBe('```python')
    set({ editor: { defaultCodeLanguage: 'python', defaultCodeLanguageWhen: 'markdown' } })
    expect(viaMenu()).toBe('```')
    // a language typed after ``` wins
    const ed = make('')
    type(ed, '```js')
    key(ed, 'Enter')
    expect(ed.markdown().split('\n')[0]).toBe('```js')
  })

  it('Default language "last": the language used last', () => {
    set({ editor: { defaultCodeLanguage: 'last' } })
    const ed = make('')
    type(ed, '```rust')
    key(ed, 'Enter')
    const ed2 = make('')
    key(ed2, 'k', { ctrl: true, shift: true })
    expect(ed2.markdown().split('\n')[0]).toBe('```rust')
  })
})

describe('Style of new elements', () => {
  it('Sublists: indentation by setting, 0 = marker width', () => {
    const T = schema.nodes
    const build = (indent: 0 | 2 | 4, ordered: boolean) => {
      set({ editor: { indentSize: indent } })
      const ed = make('')
      const p = (t: string) => T.paragraph.create(null, schema.text(t))
      const inner = T.bullet_list.create({ bullet: '-' }, T.list_item.create(null, p('b')))
      const outer = (ordered ? T.ordered_list : T.bullet_list).create(ordered ? { delim: '.' } : { bullet: '-' }, T.list_item.create(null, [p('a'), inner]))
      ed.view.dispatch(ed.view.state.tr.replaceWith(0, ed.view.state.doc.content.size, outer))
      return ed.markdown()
    }
    expect(build(0, false)).toBe('- a\n  - b')
    expect(build(4, false)).toBe('- a\n    - b')
    expect(build(2, true)).toBe('1. a\n   - b')
    expect(build(4, true)).toBe('1. a\n    - b')
    // still the same structure when read again
    const again = parse(build(4, true)).doc
    expect(again.firstChild!.firstChild!.childCount).toBe(2)
  })

  it('Underlined headings for new files, the file\'s own style wins', () => {
    set({ markdown: { headingStyle: 'setext' } })
    let ed = make('')
    type(ed, 'Titel')
    ed.run('heading:1')
    expect(ed.markdown()).toBe('Titel\n=====')
    ed.run('heading:2')
    expect(ed.markdown()).toBe('Titel\n-----')
    ed.run('heading:3')
    expect(ed.markdown()).toBe('### Titel')
    // file with # headings: stays with #
    ed = make('# Eins\n\nzwei')
    cursorAt(ed.view, 'zwei', 4)
    ed.run('heading:2')
    expect(ed.markdown()).toBe('# Eins\n\n## zwei')
    set({ markdown: { headingStyle: 'atx' } })
    ed = make('Eins\n====\n\nzwei')
    cursorAt(ed.view, 'zwei', 4)
    ed.run('heading:2')
    expect(ed.markdown()).toBe('Eins\n====\n\nzwei\n----')
  })

  it('List marker and fence by setting when the file sets none', () => {
    set({ markdown: { bullet: '*', orderedDelim: ')', fence: '~~~' } })
    let ed = make('a')
    cursorAt(ed.view, 'a', 1)
    key(ed, ']', { ctrl: true, shift: true })
    expect(ed.markdown()).toBe('* a')
    ed = make('a')
    cursorAt(ed.view, 'a', 1)
    key(ed, '[', { ctrl: true, shift: true })
    expect(ed.markdown()).toBe('1) a')
    ed = make('')
    key(ed, 'k', { ctrl: true, shift: true })
    expect(ed.markdown()).toBe('~~~\n\n~~~\n\n')
    // the file's own style wins
    ed = make('- x\n\n```\ny\n```\n\na')
    cursorAt(ed.view, 'a', 1)
    key(ed, ']', { ctrl: true, shift: true })
    key(ed, 'k', { ctrl: true, shift: true })
    const out = ed.markdown()
    expect(out).toContain('\n- a\n')
    expect(out).toContain('  ```')
    expect(out).not.toContain('~~~')
  })
})

describe('Markdown extensions in the editor', () => {
  it('Alerts on/off without a restart', () => {
    const ed = make('> [!NOTE]\n> Text')
    expect(write.querySelector('div.md-alert.md-alert-note')).not.toBeNull()
    expect(set({ markdown: { alerts: false } })).toBe(true)
    ed.refresh()
    expect(write.querySelector('.md-alert')).toBeNull()
    expect(write.querySelector('blockquote')).not.toBeNull()
    expect(ed.markdown()).toBe('> [!NOTE]\n> Text')
  })

  it('Diagrams and ```math on/off', () => {
    const src = '```mermaid\ngraph TD\n```\n\n```math\nx^2\n```\n'
    const ed = make(src)
    const pres = () => [...write.querySelectorAll('pre.md-fences')]
    expect(pres()[0].classList.contains('md-diagram')).toBe(true)
    expect(pres()[1].classList.contains('md-fences-math')).toBe(true)
    set({ markdown: { diagrams: false, codeMath: false } })
    ed.refresh()
    expect(pres()[0].classList.contains('md-diagram')).toBe(false)
    expect(pres()[0].querySelector('.md-diagram-panel')).toBeNull()
    expect(pres()[1].classList.contains('md-fences-math')).toBe(false)
    expect(ed.markdown()).toBe(src)
    set({})
    ed.refresh()
    expect(pres()[0].classList.contains('md-diagram')).toBe(true)
  })

  it('$…$ in text only with the setting', () => {
    const ed = make('a $x$ b')
    expect(write.querySelector('.md-inline-math')).toBeNull()
    set({ markdown: { inlineMath: true } })
    ed.refresh()
    expect(write.querySelector('.md-inline-math')).not.toBeNull()
  })

  it('$…$ strict (Pandoc rules) and loose (older detection)', () => {
    const close = (s: string, legacy: boolean) => dollarClose(s, 0, s.length, legacy)
    expect(close('$x$', false)).toBe(2)
    expect(close('$ x $', false)).toBe(-1)
    expect(close('$x $', false)).toBe(-1)
    expect(close('$x$1', false)).toBe(-1)
    expect(close('$ x $', true)).toBe(4)
    expect(close('$x$1', true)).toBe(2)
    expect(close('$ $', true)).toBe(-1)
    expect(close('$a\\$b$', true)).toBe(5)
    expect(close('$$x$$', true)).toBe(-1)
  })

  it('Numbering and physics in the TeX setup', () => {
    expect(texConfig()).toMatchObject({ tags: 'none', packages: { '[+]': ['mhchem'] }, load: ['[tex]/mhchem'] })
    set({ markdown: { mathNumbering: 'ams', physics: true } })
    expect(texConfig()).toMatchObject({ tags: 'ams', packages: { '[+]': ['mhchem', 'physics'] }, load: ['[tex]/mhchem', '[tex]/physics'] })
    set({ markdown: { mathNumbering: 'all' } })
    expect(texConfig().tags).toBe('all')
  })
})

describe('Round trip stays byte for byte with changed settings', () => {
  const dir = join(import.meta.dirname, 'corpus')
  for (const f of readdirSync(dir).filter((f) => f.endsWith('.md'))) {
    it(f, () => {
      set({
        editor: { indentSize: 4 },
        markdown: {
          inlineMath: true, legacyInlineMath: true, diagrams: false, codeMath: false, alerts: false, strict: false, unicodePunctuation: true,
          headingStyle: 'setext', bullet: '+', orderedDelim: ')', fence: '~~~',
        },
      })
      const src = readFileSync(join(dir, f), 'utf8')
      const { doc, session } = parse(src)
      expect(serialize(doc, session)).toBe(src)
      const ed = make(src)
      ed.refresh()
      expect(ed.markdown()).toBe(src)
    })
  }
})
