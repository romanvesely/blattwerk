// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest'
import { createEditor, type Editor } from '../src/editor/editor'
import { defaultOptions, findNext, findPrev, getSearch, replaceAll, replaceCurrent, setSearch, goTo, expand, type SearchOptions } from '../src/editor/search'
import { undo } from 'prosemirror-history'

let ed: Editor
let write: HTMLElement
const load = (src: string) => {
  document.body.innerHTML = '<div id="write"></div>'
  write = document.getElementById('write')!
  ed = createEditor(write, src)
}
const find = (q: string, o: Partial<SearchOptions> = {}) => {
  setSearch(ed.view, q, { ...defaultOptions, ...o }, 0)
  return getSearch(ed.view.state)
}
const texts = () => getSearch(ed.view.state).matches.map((m) => ed.view.state.doc.textBetween(m.from, m.to))

const SRC = 'Haus haus HAUS Hausmeister\n\nZweiter Haus-Absatz mit **fett** und *kursiv*.\n'
beforeEach(() => load(SRC))

describe('options', () => {
  it('ignores case by default, counts all', () => {
    expect(find('haus').matches).toHaveLength(5)
  })
  it('case sensitive', () => {
    find('haus', { caseSensitive: true })
    expect(texts()).toEqual(['haus'])
  })
  it('whole word', () => {
    find('haus', { wholeWord: true })
    expect(texts()).toEqual(['Haus', 'haus', 'HAUS', 'Haus'])
  })
  it('plain text is not a pattern', () => {
    load('a.c abc a+c\n')
    expect(find('a.c').matches).toHaveLength(1)
    expect(find('a+c').matches).toHaveLength(1)
  })
  it('invalid regex reports an error and no hits', () => {
    const s = find('(', { regex: true })
    expect(s.error).toBeTruthy()
    expect(s.matches).toEqual([])
  })
})

describe('unicode', () => {
  it('whole word with umlauts, case folding and astral characters', () => {
    load('Äpfel Apfel äpfel 😀 x😀y Straße\n')
    find('äpfel', { wholeWord: true })
    expect(texts()).toEqual(['Äpfel', 'äpfel'])
    expect(find('😀').matches).toHaveLength(2)
    expect(find('Straße').matches).toHaveLength(1)
  })
  it('word boundary treats letters beyond ASCII as word characters', () => {
    load('Übung Bung\n')
    find('bung', { wholeWord: true })
    expect(texts()).toEqual(['Bung'])
  })
})

describe('regex groups', () => {
  it('expands $1 and $&', () => {
    load('Meier, Anna\nSchmidt, Karl\n')
    find('(\\w+), (\\w+)', { regex: true })
    const [m] = getSearch(ed.view.state).matches
    expect(expand(m, '$2 $1', true)).toBe('Anna Meier')
    expect(expand(m, '[$&] $$', true)).toBe('[Meier, Anna] $')
    expect(expand(m, '$3', true)).toBe('$3')
    expect(expand(m, '$1', false)).toBe('$1')
  })
  it('replaces with groups', () => {
    load('Meier, Anna\n\nSchmidt, Karl\n')
    find('(\\w+), (\\w+)', { regex: true })
    replaceAll(ed.view, '$2 $1')
    expect(ed.markdown()).toBe('Anna Meier\n\nKarl Schmidt\n')
  })
})

describe('source text and markup', () => {
  it('a hit may span inline markup', () => {
    find('und \\*kursiv', { regex: true })
    expect(texts()).toEqual(['und *kursiv'])
  })
  it('hidden markdown characters only hit when the query contains them', () => {
    expect(find('fett').matches).toHaveLength(1)
    expect(find('**').matches).toHaveLength(2)
    expect(find('fett und').matches).toHaveLength(0)
  })
  it('a hit inside hidden markup is unfolded when it becomes current', () => {
    find('**')
    goTo(ed.view, 0)
    expect(write.querySelector('.md-meta:not(.md-hidden)')).toBeTruthy()
  })
  it('hits are decorated, the current one marked', () => {
    find('haus')
    expect(write.querySelectorAll('.md-search-hit').length).toBeGreaterThanOrEqual(5)
    expect(write.querySelectorAll('.md-search-select')).toHaveLength(1)
  })
})

describe('navigation', () => {
  it('next and previous wrap around and select the hit', () => {
    find('haus')
    expect(getSearch(ed.view.state).current).toBe(0)
    findNext(ed.view)
    expect(getSearch(ed.view.state).current).toBe(1)
    findPrev(ed.view)
    findPrev(ed.view)
    expect(getSearch(ed.view.state).current).toBe(4)
    const { from, to } = ed.view.state.selection
    expect(ed.view.state.doc.textBetween(from, to)).toBe('Haus')
  })
})

describe('replace', () => {
  it('replaces the current hit and moves on', () => {
    find('haus', { wholeWord: true })
    replaceCurrent(ed.view, 'Hof')
    expect(ed.markdown()).toBe('Hof haus HAUS Hausmeister\n\nZweiter Haus-Absatz mit **fett** und *kursiv*.\n')
    expect(getSearch(ed.view.state).matches).toHaveLength(3)
    expect(getSearch(ed.view.state).current).toBe(0)
  })
  it('replace all is one undo step', () => {
    find('haus')
    expect(replaceAll(ed.view, 'Hof')).toBe(5)
    expect(ed.markdown()).toContain('Hof Hof Hof Hofmeister')
    undo(ed.view.state, ed.view.dispatch)
    expect(ed.markdown()).toBe(SRC)
  })
  it('replacing with nothing deletes', () => {
    find('Haus-', { caseSensitive: true })
    replaceAll(ed.view, '')
    expect(ed.markdown()).toContain('Zweiter Absatz')
  })
  it('the hits follow document edits', () => {
    find('haus')
    ed.view.dispatch(ed.view.state.tr.insertText('Haus ', 1))
    expect(getSearch(ed.view.state).matches).toHaveLength(6)
  })
})
