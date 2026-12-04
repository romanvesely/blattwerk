// @vitest-environment jsdom
// Code fences (CodeMirror view), math blocks and inline formulas in the editor DOM.
import { describe, it, expect, beforeEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { TextSelection } from 'prosemirror-state'
import { createEditor, cursorAt, type Editor } from '../src/editor/editor'
import { modeFor, langNames } from '../src/editor/nodes/code-langs'

const corpus = (f: string) => readFileSync(join(import.meta.dirname, 'corpus', f), 'utf8')

function key(ed: Editor, k: string, mods: { ctrl?: boolean; shift?: boolean } = {}) {
  const ev = new KeyboardEvent('keydown', { key: k, ctrlKey: !!mods.ctrl, shiftKey: !!mods.shift, bubbles: true })
  return ed.view.someProp('handleKeyDown', (f) => f(ed.view, ev))
}

let write: HTMLElement
const make = (src: string) => {
  document.body.innerHTML = '<div id="write"></div>'
  write = document.getElementById('write')!
  return createEditor(write, src)
}

describe('code fences', () => {
  let ed: Editor
  beforeEach(() => {
    ed = make(corpus('04-code.md'))
  })

  it('expected structure and classes', async () => {
    const pres = [...write.querySelectorAll(':scope > pre.md-fences')]
    expect(pres.length).toBe(14)
    const js = pres[1]
    expect(js.className).toContain('md-end-block')
    expect(js.classList.contains('ty-contain-cm')).toBe(true)
    expect(js.classList.contains('modeLoaded')).toBe(true)
    expect(js.getAttribute('lang')).toBe('js')
    expect(js.getAttribute('mdtype')).toBe('fences')
    expect(js.getAttribute('contenteditable')).toBe('false')
    const cm = js.querySelector(':scope > .CodeMirror')!
    expect(cm.classList.contains('cm-s-inner')).toBe(true)
    expect(cm.getAttribute('lang')).toBe('js')
    await new Promise((r) => setTimeout(r, 0)) // the mode is set once loaded
    const inst = (cm as unknown as { CodeMirror: { getMode(): { name: string }; getTokenTypeAt(p: { line: number; ch: number }): string } }).CodeMirror
    expect(inst.getMode().name).toBe('javascript')
    expect(inst.getTokenTypeAt({ line: 0, ch: 2 })).toBe('keyword')
    expect(js.querySelector('.code-tooltip')).toBeNull()
  })

  it('language field only while the block has the cursor', () => {
    cursorAt(ed.view, 'def fib', 2)
    const py = write.querySelector('pre[lang=python]')!
    expect(py.classList.contains('md-focus')).toBe(true)
    const tip = py.lastElementChild!
    expect(tip.matches('div.code-tooltip.md-tooltip-remove[align=right]')).toBe(true)
    expect(tip.querySelector('span.ty-input.ty-input-after.ty-cm-lang-input')?.textContent).toBe('python')
    cursorAt(ed.view, 'Inline', 1)
    expect(py.querySelector('.code-tooltip')).toBeNull()
  })

  it('unchanged document saves byte for byte with the views built', () => {
    expect(ed.markdown()).toBe(corpus('04-code.md'))
    for (const f of ['05-math.md', '06-diagrams.md']) expect(make(corpus(f)).markdown()).toBe(corpus(f))
  })

  it('typing in the language field sets the info string', () => {
    cursorAt(ed.view, 'Zaun ohne', 0)
    expect(key(ed, 'ArrowDown')).toBe(true)
    const input = document.activeElement as HTMLElement
    expect(input.classList.contains('ty-cm-lang-input')).toBe(true)
    input.textContent = 'py'
    input.dispatchEvent(new InputEvent('input', { bubbles: true }))
    expect(ed.markdown()).toContain('```py\nZaun ohne Sprache\n```')
    expect(write.querySelector('pre[lang=py]')).not.toBeNull()
    // completion offers names starting with the input
    expect([...input.parentElement!.querySelectorAll('.bw-lang-menu li')].map((l) => l.textContent)).toContain('python')
  })

  it('arrow keys leave the block at its edges', () => {
    cursorAt(ed.view, 'def fib', 0)
    expect(key(ed, 'ArrowUp')).toBe(true)
    expect(ed.view.state.selection.$from.parent.textContent).toContain('console.log')
    cursorAt(ed.view, 'def fib', 0)
    key(ed, 'ArrowLeft')
    expect(ed.view.state.selection.$from.parent.textContent).toContain('console.log')
    cursorAt(ed.view, 'fib(n - 2)', 10)
    key(ed, 'ArrowRight')
    expect(ed.view.state.selection.$from.parent.textContent).toContain('println')
  })

  it('Ctrl+A selects only the block', () => {
    cursorAt(ed.view, 'println', 0)
    key(ed, 'a', { ctrl: true })
    const { from, to, $from } = ed.view.state.selection
    expect(ed.view.state.doc.textBetween(from, to)).toBe($from.parent.textContent)
  })

  it('languages and aliases', () => {
    expect(modeFor('py')?.mode).toBe('python')
    expect(modeFor('sh')?.mode).toBe('shell')
    expect(modeFor('js')?.mode).toBe('javascript')
    expect(modeFor('TS')?.mime).toBe('application/typescript')
    expect(modeFor('unbekannt')).toBeNull()
    expect(langNames().length).toBeGreaterThan(100)
  })
})

describe('writing fences', () => {
  it('a fence inside the code makes the new fence longer; an empty fence keeps one line', () => {
    const ed = make('x')
    cursorAt(ed.view, 'x', 1)
    key(ed, 'k', { ctrl: true, shift: true })
    expect(ed.markdown()).toBe('x\n\n```\n\n```\n\n')
    ed.view.dispatch(ed.view.state.tr.insertText('```js\na\n```'))
    expect(ed.markdown()).toBe('x\n\n````\n```js\na\n```\n````\n\n')
  })

  it('tilde fence and file fence style', () => {
    const ed = make('~~~\nalt\n~~~\n\nneu\n')
    cursorAt(ed.view, 'neu', 3)
    key(ed, 'k', { ctrl: true, shift: true })
    expect(ed.markdown()).toContain('~~~\nalt\n~~~\n\nneu\n\n~~~\n\n~~~\n')
  })
})

describe('math blocks', () => {
  let ed: Editor
  beforeEach(() => {
    ed = make(corpus('05-math.md'))
  })

  it('expected structure, panel while editing', () => {
    const blocks = [...write.querySelectorAll(':scope > div.mathjax-block')]
    expect(blocks.length).toBe(3)
    const b = blocks[0]
    expect(b.matches('.md-end-block.md-math-block.md-rawblock[mdtype=math_block][contenteditable=false]')).toBe(true)
    expect(b.id).toMatch(/^mathjax-n\d+$/)
    expect(b.querySelector(':scope > .md-rawblock-tooltip.md-rawblock-control')).not.toBeNull()
    expect(b.querySelector(':scope > .md-rawblock-container.md-math-container')).not.toBeNull()
    cursorAt(ed.view, '\\int_0', 0)
    expect(b.classList.contains('md-rawblock-on-edit')).toBe(true)
    expect(b.classList.contains('md-focus')).toBe(true)
    const panel = b.querySelector(':scope > .md-mathblock-panel.md-rawblock-panel')!
    expect([...panel.children].map((c) => c.className)).toEqual([
      'md-rawblock-control md-rawblock-before',
      'md-rawblock-control md-rawblock-input md-mathblock-input',
      'md-rawblock-control md-rawblock-after',
      'code-tooltip',
    ])
    expect(panel.querySelector('.md-mathblock-input .CodeMirror.cm-s-inner')).not.toBeNull()
    expect(b.querySelector(':scope > .md-math-container')).toBeNull()
  })

  it('Ctrl+Enter leaves the block (on to the next one)', () => {
    cursorAt(ed.view, '\\int_0', 0)
    expect(key(ed, 'Enter', { ctrl: true })).toBe(true)
    const [b, next] = write.querySelectorAll('div.mathjax-block')
    expect(b.classList.contains('md-rawblock-on-edit')).toBe(false)
    expect(next.classList.contains('md-rawblock-on-edit')).toBe(true)
    const last = write.querySelectorAll('div.mathjax-block')[2]
    cursorAt(ed.view, '\\begin{pmatrix} a', 0)
    key(ed, 'Enter', { ctrl: true })
    expect(last.classList.contains('md-rawblock-on-edit')).toBe(false)
    expect(ed.view.state.selection.$from.parent.textContent).toContain('Makro-Kandidat')
  })

  it('edited block is written with $$ lines; math fence and diagrams get their panel', () => {
    cursorAt(ed.view, '\\sum', 0)
    ed.view.dispatch(ed.view.state.tr.insertText('x+'))
    expect(ed.markdown()).toContain('\n$$\nx+\\sum_{k=1}^{n} k = \\frac{n(n+1)}{2}\n$$\n')
    const fence = write.querySelector('pre[lang=math]')!
    expect(fence.matches('.md-fences-math.md-fences-advanced')).toBe(true)
    expect(fence.id).toMatch(/^mathjax-n/)
    expect(fence.querySelector(':scope > .md-diagram-panel.md-fences-adv-panel > .md-diagram-panel-preview')).not.toBeNull()
    const d = make(corpus('06-diagrams.md'))
    expect(d && write.querySelectorAll('pre.md-diagram.md-fences-advanced').length).toBe(6)
  })

  it('\\(…\\) is a formula, $…$ stays text (default)', () => {
    // the wrapper repeats per text piece (markup, TeX, markup)
    const inline = [...write.querySelectorAll('.md-inline-math')]
    expect(inline.map((e) => e.textContent).join('')).toBe('\\(a + b\\)')
    expect(inline.every((e) => e.classList.contains('math-jax-postprocess'))).toBe(true)
    expect(write.querySelector('.md-inline-math .md-math-tex.md-inline-math-container')?.textContent).toBe('a + b')
    expect(write.textContent).toContain('$a^2 + b^2 = c^2$')
    cursorAt(ed.view, 'a + b', 1)
    expect(write.querySelector('.md-inline-math')!.classList.contains('md-expand')).toBe(true)
  })

  it('$$ + Enter and Ctrl+Shift+M', () => {
    const e2 = make('')
    e2.view.dispatch(e2.view.state.tr.insertText('$$'))
    key(e2, 'Enter')
    e2.view.dispatch(e2.view.state.tr.insertText('x'))
    expect(e2.markdown()).toBe('$$\nx\n$$\n\n')
    const e3 = make('a')
    e3.view.dispatch(e3.view.state.tr.setSelection(TextSelection.create(e3.view.state.doc, 2)))
    key(e3, 'm', { ctrl: true, shift: true })
    e3.view.dispatch(e3.view.state.tr.insertText('y'))
    expect(e3.markdown()).toBe('a\n\n$$\ny\n$$\n\n')
  })
})
