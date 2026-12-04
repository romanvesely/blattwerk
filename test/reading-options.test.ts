// @vitest-environment jsdom
// Strict mode, whole source of the focused block, line copy/cut and
// typographic quotes read as ASCII, each on and off without a restart.
import { describe, it, expect, afterEach } from 'vitest'
import { TextSelection } from 'prosemirror-state'
import { createEditor, cursorAt, type Editor } from '../src/editor/editor'
import { applyPrefs } from '../src/editor/nodes/options'
import { parseInline } from '../src/editor/inline'
import { renderMarkdown } from '../src/main/export/markdown'
import { DEFAULT_PREFS, type Prefs } from '../src/prefs/schema'

type Part = { editor?: Partial<Prefs['editor']>; markdown?: Partial<Prefs['markdown']> }
const set = (p: Part) =>
  applyPrefs({ editor: { ...DEFAULT_PREFS.editor, ...p.editor }, markdown: { ...DEFAULT_PREFS.markdown, ...p.markdown } })

afterEach(() => set({}))

let write: HTMLElement
const make = (src: string) => {
  document.body.innerHTML = '<div id="write"></div>'
  write = document.getElementById('write')!
  return createEditor(write, src)
}
const type = (ed: Editor, text: string) => ed.view.dispatch(ed.view.state.tr.insertText(text))
const tags = () => [...write.children].map((e) => e.tagName.toLowerCase())

describe('Strict mode', () => {
  it('default on: #Title stays a paragraph, off: a heading; bytes stay', () => {
    const src = '#Titel ohne Leerzeichen\n\n####### sieben\n\n# Echt #\n'
    const ed = make(src)
    expect(tags()).toEqual(['p', 'p', 'h1'])
    set({ markdown: { strict: false } })
    ed.refresh()
    expect(tags()).toEqual(['h1', 'p', 'h1'])
    const meta = write.querySelector('h1 .md-header-span')!
    expect(meta.textContent).toBe('#')
    expect(write.querySelector('h1')!.textContent).toBe('#Titel ohne Leerzeichen')
    expect(ed.markdown()).toBe(src)
    set({ markdown: { strict: true } })
    ed.refresh()
    expect(tags()).toEqual(['p', 'p', 'h1'])
    expect(ed.markdown()).toBe(src)
  })

  it('typed: in loose mode #Text becomes a heading at once and is saved with a space', () => {
    set({ markdown: { strict: false } })
    const ed = make('')
    type(ed, '#Getippt')
    expect(tags()).toEqual(['h1'])
    expect(ed.markdown()).toBe('# Getippt')
    set({ markdown: { strict: true } })
    const ed2 = make('')
    type(ed2, '#Getippt')
    expect(tags()).toEqual(['p'])
    expect(ed2.markdown()).toBe('#Getippt')
  })

  it('in loose mode a heading interrupts a paragraph, also in a quote', () => {
    set({ markdown: { strict: false } })
    const ed = make('> a\n> ##b')
    expect([...write.querySelector('blockquote')!.children].map((e) => e.tagName)).toEqual(['P', 'H2'])
    expect(ed.markdown()).toBe('> a\n> ##b')
  })

  it('the export follows the setting', () => {
    expect(renderMarkdown('#Titel').body).toContain('<p>#Titel</p>')
    set({ markdown: { strict: false } })
    expect(renderMarkdown('#Titel').body).toMatch(/<h1[^>]*>Titel<\/h1>/)
    expect(renderMarkdown('##x ##').body).toMatch(/<h2[^>]*>x<\/h2>/)
  })
})

describe('Source of simple blocks at the cursor', () => {
  const src = '## Titel mit **fett**\n\nEin **fettes** und *schiefes* Wort'
  const hidden = (sel: string) => write.querySelector(sel)!.classList.contains('md-hidden')

  it('off: only the piece at the cursor unfolds', () => {
    const ed = make(src)
    cursorAt(ed.view, 'Wort')
    const metas = [...write.querySelectorAll('p .md-meta')]
    expect(metas.length).toBe(4)
    expect(metas.every((m) => m.classList.contains('md-hidden'))).toBe(true)
    cursorAt(ed.view, 'Titel')
    expect(hidden('h2 .md-header-span')).toBe(false)
    expect(hidden('h2 .md-pair-s .md-meta')).toBe(true)
  })

  it('on: the whole block with the cursor shows its source, the others do not', () => {
    set({ editor: { showSourceOnFocus: true } })
    const ed = make(src)
    cursorAt(ed.view, 'Wort')
    expect([...write.querySelectorAll('p .md-meta')].every((m) => !m.classList.contains('md-hidden'))).toBe(true)
    expect(hidden('h2 .md-header-span')).toBe(true)
    cursorAt(ed.view, 'Titel')
    expect(hidden('h2 .md-pair-s .md-meta')).toBe(false)
    expect([...write.querySelectorAll('p .md-meta')].every((m) => m.classList.contains('md-hidden'))).toBe(true)
    expect(ed.markdown()).toBe(src)
  })
})

/** A clipboard event with a fake clipboardData; returns what was put there. */
function clip(ed: Editor, kind: 'copy' | 'cut') {
  const data: Record<string, string> = {}
  const ev = new Event(kind, { bubbles: true, cancelable: true })
  Object.defineProperty(ev, 'clipboardData', {
    value: { setData: (t: string, v: string) => (data[t] = v), clearData: () => {}, getData: (t: string) => data[t] ?? '' },
  })
  ed.view.dom.dispatchEvent(ev)
  return { data, prevented: ev.defaultPrevented }
}

describe('Copy/cut a line without selection', () => {
  it('off (default): nothing happens', () => {
    const ed = make('eins\n\nzwei')
    cursorAt(ed.view, 'zwei', 3)
    const r = clip(ed, 'cut')
    expect(r.data['text/plain']).toBeUndefined()
    expect(ed.markdown()).toBe('eins\n\nzwei')
  })

  it('on: Ctrl+X cuts the paragraph, Ctrl+C copies it', () => {
    set({ editor: { copyWholeLine: true } })
    const ed = make('eins\n\nzwei')
    cursorAt(ed.view, 'zwei', 3)
    const c = clip(ed, 'copy')
    expect(c).toEqual({ data: { 'text/plain': 'zwei' }, prevented: true })
    expect(ed.markdown()).toBe('eins\n\nzwei')
    const x = clip(ed, 'cut')
    expect(x.data['text/plain']).toBe('zwei')
    // the remaining block keeps its line ending (serializer, as after any deletion of the last block)
    expect(ed.markdown()).toBe('eins\n')
  })

  it('on: one line of several, list item, cell, last block', () => {
    set({ editor: { copyWholeLine: true } })
    let ed = make('a **b**\nzwei\ndrei')
    cursorAt(ed.view, 'zwei', 1)
    expect(clip(ed, 'cut').data['text/plain']).toBe('zwei')
    expect(ed.markdown().trimEnd()).toBe('a **b**\ndrei')
    cursorAt(ed.view, 'drei')
    clip(ed, 'cut')
    expect(ed.markdown().trimEnd()).toBe('a **b**')
    ed = make('- x\n- y\n')
    cursorAt(ed.view, 'y')
    clip(ed, 'cut')
    expect(ed.markdown()).toBe('- x\n')
    ed = make('| a | b |\n| - | - |\n| c | d |\n')
    cursorAt(ed.view, 'c')
    expect(clip(ed, 'cut').data['text/plain']).toBe('c')
    expect(write.querySelectorAll('table td').length).toBe(2)
    ed = make('nur')
    cursorAt(ed.view, 'nur')
    clip(ed, 'cut')
    expect(ed.markdown()).toBe('')
  })

  it('with a selection: normal copying stays', () => {
    set({ editor: { copyWholeLine: true } })
    const ed = make('eins zwei')
    ed.view.dispatch(ed.view.state.tr.setSelection(TextSelection.create(ed.view.state.doc, 1, 5)))
    const r = clip(ed, 'copy')
    expect(r.data['text/plain']).not.toBe('eins zwei')
  })
})

describe('Read typographic punctuation as ASCII', () => {
  const link = (s: string) => parseInline(s, 0, s.length, {}).find((x) => x.kind === 'link')
  it('link titles in “…” and ‘…’ only with the setting', () => {
    expect(link('[a](u “Titel”)')).toBeUndefined()
    set({ markdown: { unicodePunctuation: true } })
    expect(link('[a](u “Titel”)')).toMatchObject({ href: 'u', title: 'Titel' })
    expect(link('[a](u ‘T’)')).toMatchObject({ title: 'T' })
    expect(link('[a](u „T“)')).toMatchObject({ title: 'T' })
    expect(link('[a](u "T")')).toMatchObject({ title: 'T' })
  })

  it('in the editor without a restart, bytes stay', () => {
    const src = '[a](u “Titel”)'
    const ed = make(src)
    expect(write.querySelector('a')).toBeNull()
    set({ markdown: { unicodePunctuation: true } })
    ed.refresh()
    expect(write.querySelector('a')!.getAttribute('title')).toBe('Titel')
    expect(ed.markdown()).toBe(src)
  })
})
