// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest'
import { createEditor, cursorAt, type Editor } from '../src/editor/editor'
import { TextSelection } from 'prosemirror-state'
import { headingSlug } from '../src/editor/decorations'

const SRC = '# Titel\n\nEin Absatz mit **fett**, *kursiv*, `code` und [link](https://example.org).\n\nZweiter Absatz.\n'

const visibleMeta = (root: Element) => [...root.querySelectorAll('.md-meta:not(.md-hidden)')].map((e) => e.textContent)
const hiddenMeta = (root: Element) => [...root.querySelectorAll('.md-meta.md-hidden')].map((e) => e.textContent)

function key(ed: Editor, k: string, mods: { ctrl?: boolean; shift?: boolean } = {}) {
  const ev = new KeyboardEvent('keydown', { key: k, ctrlKey: !!mods.ctrl, shiftKey: !!mods.shift, bubbles: true })
  ed.view.someProp('handleKeyDown', (f) => f(ed.view, ev))
}

let ed: Editor
let write: HTMLElement
let changes: boolean[]
beforeEach(() => {
  document.body.innerHTML = '<div id="write"></div>'
  write = document.getElementById('write')!
  changes = []
  ed = createEditor(write, SRC, { onChange: (d) => changes.push(d) })
})

describe('reveal at cursor', () => {
  it('cursor outside: all markup hidden, text formatted', () => {
    cursorAt(ed.view, 'Zweiter', 3)
    expect(visibleMeta(write)).toEqual([])
    expect(hiddenMeta(write)).toEqual(['# ', '**', '**', '*', '*', '`', '`', '[', '](https://example.org)'])
    expect(write.querySelector('p strong')?.textContent).toBe('fett')
    expect(write.querySelector('p em')?.textContent).toBe('kursiv')
    expect(write.querySelector('p code')?.textContent).toBe('code')
    const a = write.querySelector('p a')!
    expect(a.textContent).toBe('link')
    expect(a.getAttribute('href')).toBe('https://example.org')
  })
  it('cursor in bold: only its markup shows', () => {
    cursorAt(ed.view, 'fett', 2)
    expect(visibleMeta(write)).toEqual(['**', '**'])
    expect(write.querySelector('.md-pair-s:has(> strong)')?.classList.contains('md-expand')).toBe(true)
    expect(write.querySelector('.md-pair-s:has(> em)')?.classList.contains('md-expand')).toBe(false)
  })
  it('cursor in heading shows the # marker, block gets md-focus', () => {
    cursorAt(ed.view, 'Titel', 2)
    expect(visibleMeta(write)).toEqual(['# '])
    expect(write.querySelector('h1')?.classList.contains('md-focus')).toBe(true)
  })
  it('blocks carry the theme attributes', () => {
    const h1 = write.querySelector('h1')!
    expect(h1.getAttribute('mdtype')).toBe('heading')
    expect(h1.getAttribute('cid')).toMatch(/^n\d+$/)
    expect(write.querySelector('p')!.classList.contains('md-end-block')).toBe(true)
  })
})

describe('shortcuts', () => {
  it('Ctrl+B wraps the selection, again unwraps', () => {
    const view = ed.view
    cursorAt(view, 'Zweiter', 0)
    const from = view.state.selection.from
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, from, from + 7)))
    key(ed, 'b', { ctrl: true })
    expect(ed.markdown()).toContain('**Zweiter** Absatz.')
    key(ed, 'b', { ctrl: true })
    expect(ed.markdown()).toBe(SRC)
  })
  it('Ctrl+I inside emphasis removes it', () => {
    cursorAt(ed.view, 'kursiv', 2)
    key(ed, 'i', { ctrl: true })
    expect(ed.markdown()).toBe(SRC.replace('*kursiv*', 'kursiv'))
  })
  it('Ctrl+2 makes a heading, Ctrl+0 a paragraph again', () => {
    cursorAt(ed.view, 'Zweiter', 2)
    key(ed, '2', { ctrl: true })
    expect(ed.markdown()).toBe(SRC.replace('Zweiter Absatz.', '## Zweiter Absatz.'))
    expect(write.querySelector('h2')?.textContent).toBe('## Zweiter Absatz.')
    key(ed, '0', { ctrl: true })
    expect(ed.markdown()).toBe(SRC)
    cursorAt(ed.view, 'Titel', 0)
    key(ed, '3', { ctrl: true })
    expect(ed.markdown()).toBe(SRC.replace('# Titel', '### Titel'))
  })
  it('typing "# " at the start of a paragraph turns it into a heading', () => {
    cursorAt(ed.view, 'Zweiter', 0)
    ed.view.dispatch(ed.view.state.tr.insertText('# '))
    expect(write.querySelector('h1:not(:first-child)')?.textContent).toBe('# Zweiter Absatz.')
  })
  it('undo and redo', () => {
    cursorAt(ed.view, 'fett', 4)
    ed.view.dispatch(ed.view.state.tr.insertText('er'))
    expect(ed.markdown()).toBe(SRC.replace('**fett**', '**fetter**'))
    expect(ed.dirty()).toBe(true)
    key(ed, 'z', { ctrl: true })
    expect(ed.markdown()).toBe(SRC)
    expect(ed.dirty()).toBe(false)
    key(ed, 'z', { ctrl: true, shift: true })
    expect(ed.markdown()).toBe(SRC.replace('**fett**', '**fetter**'))
    key(ed, 'z', { ctrl: true })
    key(ed, 'y', { ctrl: true })
    expect(ed.markdown()).toBe(SRC.replace('**fett**', '**fetter**'))
    expect(changes).toEqual([true, false, true, false, true])
  })
  it('saving keeps undo history and bytes', () => {
    cursorAt(ed.view, 'Zweiter', 0)
    ed.view.dispatch(ed.view.state.tr.insertText('X'))
    const saved = ed.markdown()
    ed.markSaved()
    expect(ed.dirty()).toBe(false)
    expect(ed.markdown()).toBe(saved)
    key(ed, 'z', { ctrl: true })
    expect(ed.markdown()).toBe(SRC)
  })
  it('menu commands run the same commands', () => {
    cursorAt(ed.view, 'Zweiter', 2)
    expect(ed.run('heading:1')).toBe(true)
    expect(ed.markdown()).toContain('# Zweiter')
    ed.run('undo')
    expect(ed.markdown()).toBe(SRC)
  })
})

describe('theme contract: inline DOM', () => {
  it('markup sits inside its pair span, content tag inside too', () => {
    cursorAt(ed.view, 'Zweiter', 3)
    const metas = [...write.querySelectorAll('p .md-meta')]
    expect(metas.length).toBeGreaterThan(0)
    const wrappers = ['md-pair-s', 'md-link', 'md-image']
    for (const m of metas) expect(wrappers.some((c) => m.parentElement!.classList.contains(c))).toBe(true)
    const pair = write.querySelector('p strong')!.parentElement!
    expect(pair.classList.contains('md-pair-s')).toBe(true)
    expect(pair.hasAttribute('md-inline')).toBe(true)
    // known gap: decorations do not merge, so the wrapper repeats for markup and element
    const bold = [...write.querySelectorAll('p > .md-pair-s')].slice(0, 3).map((e) => e.firstElementChild!)
    expect(bold.map((e) => e.tagName + '.' + e.className)).toEqual([
      'SPAN.md-meta md-before md-hidden', 'STRONG.', 'SPAN.md-meta md-after md-hidden',
    ])
    expect(write.querySelector('p code')!.parentElement!.getAttribute('spellcheck')).toBe('false')
    const link = write.querySelector('p a')!.parentElement!
    expect(link.className).toBe('md-link md-meta-i-c')
    expect(write.querySelector('p .md-link > .md-meta.md-before.md-meta-i')?.textContent).toBe('[')
  })
  it('nested emphasis: strong > em pair > em', () => {
    document.body.innerHTML = '<div id="write"></div>'
    write = document.getElementById('write')!
    ed = createEditor(write, 'a **b *c* d** e\n')
    const em = write.querySelector('strong > .md-pair-s > em')
    expect(em?.textContent).toBe('c')
  })
  it('plain runs are span.md-plain, markup never is', () => {
    cursorAt(ed.view, 'Zweiter', 3)
    const plain = [...write.querySelectorAll('.md-plain')].map((e) => e.textContent).join('|')
    expect(plain).toContain('Zweiter Absatz.')
    expect(plain).toContain('Ein Absatz mit ')
    expect(write.querySelector('.md-meta .md-plain, .md-plain .md-meta')).toBeNull()
    for (const e of write.querySelectorAll('.md-plain')) expect(e.hasAttribute('md-inline')).toBe(true)
  })
  it('each plain run between two elements is its own span, the one with the cursor is expanded', () => {
    cursorAt(ed.view, 'Ein Absatz', 2)
    const p = write.querySelector('p')!
    const runs = [...p.children].filter((e) => e.classList.contains('md-plain')).map((e) => e.textContent)
    expect(runs).toEqual(['Ein Absatz mit ', ', ', ', ', ' und ', '.'])
    expect([...write.querySelectorAll('.md-expand')].map((e) => e.textContent)).toEqual(['Ein Absatz mit '])
  })
  it('only the nearest container of the focus block gets md-focus-container', () => {
    document.body.innerHTML = '<div id="write"></div>'
    write = document.getElementById('write')!
    ed = createEditor(write, '> - eins\n> - zwei\n\nfrei\n')
    cursorAt(ed.view, 'zwei', 1)
    const cont = [...write.querySelectorAll('.md-focus-container')].map((e) => e.tagName)
    expect(cont).toEqual(['LI'])
    expect(write.querySelector('.md-focus')!.textContent).toBe('zwei')
    cursorAt(ed.view, 'frei', 1)
    expect(write.querySelectorAll('.md-focus-container').length).toBe(0)
  })
})

describe('image preview', () => {
  const IMG = 'Text\n\n![Rosa *Fläche*](bilder/rosa.png "T")\n'
  beforeEach(() => {
    document.body.innerHTML = '<div id="write"></div>'
    write = document.getElementById('write')!
    ed = createEditor(write, IMG)
    ed.setImageResolver((s) => 'file:///doc/' + s)
  })
  it('collapsed: source hidden, picture shown with resolved src', () => {
    cursorAt(ed.view, 'Text', 1)
    const img = write.querySelector('.md-image-preview img') as HTMLImageElement
    expect(img.getAttribute('src')).toBe('file:///doc/bilder/rosa.png')
    expect(img.getAttribute('alt')).toBe('Rosa *Fläche*')
    expect(write.querySelector('.md-image-alt')!.classList.contains('md-hidden')).toBe(true)
    expect(write.querySelector('.md-image-preview')!.classList.contains('md-expand')).toBe(false)
  })
  it('cursor inside: source visible, picture below', () => {
    cursorAt(ed.view, 'Rosa', 1)
    expect(write.querySelector('.md-image-alt')!.classList.contains('md-hidden')).toBe(false)
    expect(visibleMeta(write)).toContain('![')
    expect(write.querySelector('.md-image-preview')!.classList.contains('md-expand')).toBe(true)
    expect(write.querySelector('span.md-image:not(.md-image-preview)')!.classList.contains('md-expand')).toBe(true)
  })
  it('the widget adds no text: markdown unchanged', () => {
    expect(write.querySelector('p:last-child')!.textContent).toBe('![Rosa *Fläche*](bilder/rosa.png "T")')
    expect(ed.markdown()).toBe(IMG)
  })
})

describe('heading anchors', () => {
  it('headings carry no id in the editor', () => {
    document.body.innerHTML = '<div id="write"></div>'
    write = document.getElementById('write')!
    ed = createEditor(write, '# Links und *Bilder*\n\nSetext Über\n---\n')
    expect([...write.querySelectorAll('h1, h2')].map((h) => h.hasAttribute('id'))).toEqual([false, false])
  })
  it('the slug for anchor links comes from the visible text', () => {
    expect(headingSlug('Links und Bilder')).toBe('links-und-bilder')
    expect(headingSlug(' Setext Über! ')).toBe('setext-über')
  })
})
