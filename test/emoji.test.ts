// @vitest-environment jsdom
// Emoji short codes: recognition, display, suggestion list, export.
import { describe, it, expect, afterEach } from 'vitest'
import { TextSelection } from 'prosemirror-state'
import { parseInline, walkSpans, type InlineSpan } from '../src/editor/inline'
import { createEditor, cursorAt, type Editor } from '../src/editor/editor'
import { emojiKey, suggestEmoji } from '../src/editor/emoji'
import { applyPrefs } from '../src/editor/nodes/options'
import { renderMarkdown } from '../src/main/export/markdown'
import { DEFAULT_PREFS } from '../src/prefs/schema'

const emojis = (src: string) => {
  const out: [string, string][] = []
  walkSpans(parseInline(src), (s: InlineSpan) => {
    if (s.kind === 'emoji') out.push([src.slice(s.from, s.to), s.text!])
  })
  return out
}

const setMode = (emojiSuggest: 'esc' | 'auto') =>
  applyPrefs({ editor: { ...DEFAULT_PREFS.editor, emojiSuggest }, markdown: { ...DEFAULT_PREFS.markdown } })

afterEach(() => setMode('esc'))

let write: HTMLElement
const make = (src: string) => {
  document.body.innerHTML = '<content><div id="write"></div></content>'
  write = document.getElementById('write')!
  return createEditor(write, src)
}
const key = (ed: Editor, k: string) => {
  const ev = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true })
  return ed.view.someProp('handleKeyDown', (f) => f(ed.view, ev)) ?? false
}
const type = (ed: Editor, text: string) => {
  for (const ch of text) ed.view.dispatch(ed.view.state.tr.insertText(ch))
}
const list = () => document.getElementById('ty-auto-suggest')!
const items = () => [...list().querySelectorAll('li')].map((li) => li.dataset.name)
const toEnd = (ed: Editor) => ed.view.dispatch(ed.view.state.tr.setSelection(TextSelection.atEnd(ed.view.state.doc)))

describe('Detection', () => {
  it('known shortcodes as on GitHub', () => {
    expect(emojis(':smile: :+1: :-1: :heart: :tada: :rose:')).toEqual([
      [':smile:', '😄'], [':+1:', '👍'], [':-1:', '👎'], [':heart:', '❤️'], [':tada:', '🎉'], [':rose:', '🌹'],
    ])
  })
  it('unknown names, capitals and empty ones stay text', () => {
    expect(emojis(':nichtvorhanden: :Smile: :: : smile:')).toEqual([])
  })
  it('Escaping prevents it', () => {
    expect(emojis('\\:smile: und :smile\\:')).toEqual([])
  })
  it('not in code, math, HTML, link addresses and autolinks', () => {
    expect(emojis('`:smile:` \\(:smile:\\) <span title=":smile:"> [x](http://a/:smile:) <http://a/:smile:>')).toEqual([])
  })
  it('but in link text and emphasis', () => {
    expect(emojis('[a :smile: b](u) *:tada:*')).toEqual([[':smile:', '😄'], [':tada:', '🎉']])
  })
  it('inside a word and one after another', () => {
    expect(emojis('a:smile:b:xyz:heart:')).toEqual([[':smile:', '😄'], [':heart:', '❤️']])
  })
  it('the same matches as the export', () => {
    for (const src of ['a:smile:b:xyz:heart:', ':x::x:', '::smile::', ':smile:smile:', ':+1::-1:', '_:smile:_', ':smiley_cat: :e-mail:']) {
      let shown = ''
      let at = 0
      walkSpans(parseInline(src), (s) => {
        if (s.kind !== 'emoji') return
        shown += src.slice(at, s.from) + s.text
        at = s.to
      })
      shown += src.slice(at)
      const body = renderMarkdown(src).body.replace(/<\/?(p|em)>|\n/g, '')
      expect(body.replace(/<\/?em>/g, '')).toBe(shown.replace(/^_(.*)_$/, '$1'))
    }
  })
})

describe('Display', () => {
  it('span.md-emoji > span.md-emoji-span[data-emoji] > span.md-meta, source hidden', () => {
    const ed = make('ein :smile: hier\n\nzweiter')
    cursorAt(ed.view, 'zweiter')
    const el = write.querySelector('span.md-emoji')!
    expect(el.getAttribute('data-content')).toBe('smile')
    expect(el.hasAttribute('md-inline')).toBe(true)
    expect(el.classList.contains('md-expand')).toBe(false)
    const inner = el.querySelector(':scope > span.md-emoji-span')!
    expect(inner.getAttribute('data-emoji')).toBe('😄')
    const meta = inner.querySelector(':scope > span.md-meta')!
    expect(meta.classList.contains('md-hidden')).toBe(true)
    expect(meta.textContent).toBe(':smile:')
  })
  it('with the cursor inside: the source', () => {
    const ed = make('ein :smile: hier')
    cursorAt(ed.view, 'smile', 2)
    const el = write.querySelector('span.md-emoji')!
    expect(el.classList.contains('md-expand')).toBe(true)
    expect(el.querySelector('.md-meta')!.classList.contains('md-hidden')).toBe(false)
  })
  it('the shortcode is what gets saved', () => {
    const ed = make('')
    type(ed, 'ein :smile: hier')
    expect(ed.markdown()).toBe('ein :smile: hier')
  })
  it('no emoji in code spans', () => {
    make('`:smile:`')
    expect(write.querySelector('.md-emoji')).toBeNull()
  })
})

describe('Suggestions', () => {
  it('order: exact, then prefix (shorter first), then contained', () => {
    expect(suggestEmoji('sm')[0]).toBe('smile')
    expect(suggestEmoji('heart')[0]).toBe('heart')
    expect(suggestEmoji('zzzz')).toEqual([])
    expect(suggestEmoji('ose').length).toBeGreaterThan(0)
  })

  it('esc: list only after Esc, Enter writes :smile:', () => {
    const ed = make('')
    type(ed, 'ein :sm')
    expect(list().hidden).toBe(true)
    expect(key(ed, 'Escape')).toBe(true)
    expect(list().hidden).toBe(false)
    expect(items()[0]).toBe('smile')
    expect(list().querySelector('li.active')!.textContent).toContain(':smile:')
    expect(key(ed, 'Enter')).toBe(true)
    expect(ed.markdown()).toBe('ein :smile:')
    expect(list().hidden).toBe(true)
    expect(write.querySelector('span.md-emoji[data-content=smile]')).not.toBeNull()
  })

  it('esc: Esc without a shortcode before it does nothing', () => {
    const ed = make('')
    type(ed, 'ein sm')
    expect(key(ed, 'Escape')).toBe(false)
    expect(list().hidden).toBe(true)
  })

  it('auto: list while typing from two characters on, arrows choose, Tab takes', () => {
    setMode('auto')
    const ed = make('')
    type(ed, 'x :s')
    expect(list().hidden).toBe(true)
    type(ed, 'm')
    expect(list().hidden).toBe(false)
    expect(items()[0]).toBe('smile')
    key(ed, 'ArrowDown')
    const second = items()[1]
    expect(list().querySelector('li.active')!.getAttribute('data-name')).toBe(second)
    key(ed, 'ArrowUp')
    key(ed, 'ArrowUp')
    expect(list().querySelector('li.active')!.getAttribute('data-name')).toBe(items()[items().length - 1])
    key(ed, 'ArrowDown')
    key(ed, 'ArrowDown')
    expect(key(ed, 'Tab')).toBe(true)
    expect(ed.markdown()).toBe(`x :${second}:`)
  })

  it('auto: list follows the typing, Esc closes it and it stays closed', () => {
    setMode('auto')
    const ed = make('')
    type(ed, ':tad')
    expect(items()[0]).toBe('tada')
    key(ed, 'Escape')
    expect(list().hidden).toBe(true)
    type(ed, 'a')
    expect(list().hidden).toBe(true)
    // Enter then writes a new line as usual
    expect(ed.markdown()).toBe(':tada')
  })

  it('auto: not after digits or letters (8:30, http://), not in code', () => {
    setMode('auto')
    const ed = make('')
    type(ed, 'um 8:30 und a:sm')
    expect(list().hidden).toBe(true)
    const ed2 = make('`x')
    toEnd(ed2)
    type(ed2, ' :sm`')
    ed2.view.dispatch(ed2.view.state.tr.setSelection(TextSelection.create(ed2.view.state.doc, 7)))
    expect(emojiKey.getState(ed2.view.state)!.open).toBe(false)
  })

  it('a space closes the list', () => {
    setMode('auto')
    const ed = make('')
    type(ed, ':sm')
    expect(list().hidden).toBe(false)
    type(ed, ' ')
    expect(list().hidden).toBe(true)
  })

  it('a click takes the suggestion', () => {
    setMode('auto')
    const ed = make('')
    type(ed, 'a :ros')
    const li = [...list().querySelectorAll('li')].find((l) => l.dataset.name === 'rose')!
    li.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))
    expect(ed.markdown()).toBe('a :rose:')
  })
})

describe('Export', () => {
  it(':name: becomes the character, \\: and code stay', () => {
    const { body } = renderMarkdown('ein :smile: hier, \\:smile:, `:smile:`, :nichtvorhanden: und :) bleibt')
    expect(body).toBe('<p>ein 😄 hier, :smile:, <code>:smile:</code>, :nichtvorhanden: und :) bleibt</p>\n')
  })
})
