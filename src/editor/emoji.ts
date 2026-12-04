// Suggestion list for emoji short codes. With the cursor behind `:abc` the list offers
// matching names: after Esc (setting `esc`, the default) or already while typing (`auto`, from
// two characters on). Arrows choose, Enter/Tab/click write `:name:`, Esc closes. The list is
// `#ty-auto-suggest.auto-suggest-container > ul > li`, next to #write.

import { Plugin, PluginKey, type EditorState, type Transaction } from 'prosemirror-state'
import type { EditorView } from 'prosemirror-view'
import { EMOJI_NAMES, emojiChar, isEmojiNameChar } from './emoji-names'
import { parseInline, walkSpans } from './inline'
import { inlineRange } from './decorations'
import { prefs } from './nodes/options'

/** Characters typed after `:` before the list opens by itself (setting `auto`). */
export const AUTO_MIN = 2
const MAX_ITEMS = 8

/** Names for a query: exact match, then names starting with it (shorter first), then names containing it. */
export function suggestEmoji(query: string, max = MAX_ITEMS): string[] {
  const starts: string[] = []
  const inside: string[] = []
  for (const name of EMOJI_NAMES) {
    if (name.startsWith(query)) starts.push(name)
    else if (inside.length < max && name.includes(query)) inside.push(name)
  }
  // stable sort keeps the data order among names of equal length (smile before smirk)
  starts.sort((a, b) => a.length - b.length)
  return [...starts, ...inside].slice(0, max)
}

interface Query {
  /** position of the `:` */
  from: number
  /** cursor */
  to: number
  query: string
}

/** The short code being typed at an empty cursor: `:` after a blank, punctuation or the block start, then name characters. */
export function emojiQuery(state: EditorState): Query | null {
  const { $from, empty } = state.selection
  if (!empty) return null
  const node = $from.parent
  if (!node.isTextblock || node.type.spec.code) return null
  const text = node.textContent
  const at = $from.parentOffset
  let i = at
  while (i > 0 && isEmojiNameChar(text.charCodeAt(i - 1))) i--
  if (i === 0 || text.charCodeAt(i - 1) !== 0x3a) return null
  const colon = i - 1
  // not glued to a word or number (`8:30`, `http://`), not escaped
  if (colon > 0 && /[\p{L}\p{N}\\:/]/u.test(text[colon - 1])) return null
  const range = inlineRange(node)
  if (!range || colon < range[0]) return null
  // not in code, a formula, HTML, an autolink or a link destination
  let blocked = false
  walkSpans(parseInline(text, range[0], Math.max(range[1], at)), (s) => {
    if (colon < s.from || colon >= s.to) return
    if (s.kind === 'code' || s.kind === 'math' || s.kind === 'html' || s.kind === 'autolink' || s.kind === 'escape' || s.kind === 'entity') blocked = true
    if ((s.kind === 'link' || s.kind === 'image') && colon >= s.close[0]) blocked = true
  })
  if (blocked) return null
  const start = $from.start()
  return { from: start + colon, to: start + at, query: text.slice(i, at) }
}

interface SuggestState {
  open: boolean
  from: number
  to: number
  items: string[]
  index: number
  /** `:` position where the list was closed with Esc: it does not reopen by itself there */
  dismissed: number
}

const CLOSED: SuggestState = { open: false, from: -1, to: -1, items: [], index: 0, dismissed: -1 }

export const emojiKey = new PluginKey<SuggestState>('emoji-suggest')

type Meta = { open: true } | { close: true } | { index: number }

function next(tr: Transaction, prev: SuggestState, state: EditorState): SuggestState {
  const meta = tr.getMeta(emojiKey) as Meta | undefined
  const q = emojiQuery(state)
  if (!q) return CLOSED
  const dismissed = prev.dismissed >= 0 && tr.mapping.map(prev.dismissed) === q.from ? q.from : -1
  if (meta && 'close' in meta) return { ...CLOSED, dismissed: q.from }
  const same = prev.open && tr.mapping.map(prev.from) === q.from
  let open = same || (meta !== undefined && 'open' in meta)
  if (!open && tr.docChanged && prefs.editor.emojiSuggest === 'auto' && q.query.length >= AUTO_MIN && dismissed < 0) open = true
  if (!open) return { ...CLOSED, dismissed }
  const items = suggestEmoji(q.query)
  if (!items.length) return { ...CLOSED, dismissed }
  let index = same && items.join() === prev.items.join() ? prev.index : 0
  if (meta && 'index' in meta) index = (meta.index + items.length) % items.length
  return { open: true, from: q.from, to: q.to, items, index, dismissed }
}

/** Write `:name:` in place of the typed `:abc`. */
export function acceptEmoji(view: EditorView, name: string) {
  const st = emojiKey.getState(view.state)
  if (!st?.open) return false
  view.dispatch(view.state.tr.insertText(`:${name}:`, st.from, st.to).scrollIntoView())
  return true
}

class ListView {
  dom: HTMLElement
  list: HTMLUListElement
  shown = ''

  constructor(readonly view: EditorView) {
    this.dom = document.createElement('div')
    this.dom.id = 'ty-auto-suggest'
    this.dom.className = 'auto-suggest-container'
    this.dom.hidden = true
    this.dom.setAttribute('role', 'listbox')
    this.list = document.createElement('ul')
    this.dom.appendChild(this.list)
    // a click picks the item; mousedown keeps the focus in the editor
    this.dom.addEventListener('mousedown', (e) => {
      e.preventDefault()
      const li = (e.target as HTMLElement).closest('li')
      if (li?.dataset.name) acceptEmoji(this.view, li.dataset.name)
    })
    ;(view.dom.parentElement ?? document.body).appendChild(this.dom)
    window.addEventListener('scroll', this.onScroll, true)
    this.update()
  }

  update() {
    const st = emojiKey.getState(this.view.state)
    if (!st?.open) {
      this.dom.hidden = true
      this.shown = ''
      return
    }
    const key = st.items.join(' ') + '|' + st.index
    if (key !== this.shown) {
      this.shown = key
      this.list.replaceChildren(
        ...st.items.map((name, i) => {
          const li = document.createElement('li')
          li.dataset.name = name
          li.setAttribute('role', 'option')
          if (i === st.index) {
            li.className = 'active'
            li.setAttribute('aria-selected', 'true')
          }
          const ch = document.createElement('span')
          ch.className = 'md-emoji-char'
          ch.textContent = emojiChar(name) ?? ''
          const label = document.createElement('span')
          label.className = 'md-emoji-name'
          label.textContent = `:${name}:`
          li.append(ch, label)
          return li
        }),
      )
    }
    this.dom.hidden = false
    this.place(st.from)
    this.list.querySelector('li.active')?.scrollIntoView?.({ block: 'nearest' })
  }

  /** Fixed below the `:`, moved along when the page scrolls. */
  place(pos: number) {
    try {
      const c = this.view.coordsAtPos(pos)
      this.dom.style.left = `${Math.round(c.left)}px`
      this.dom.style.top = `${Math.round(c.bottom + 4)}px`
    } catch {
      // no layout (tests)
    }
  }

  onScroll = () => {
    const st = emojiKey.getState(this.view.state)
    if (st?.open) this.place(st.from)
  }

  destroy() {
    window.removeEventListener('scroll', this.onScroll, true)
    this.dom.remove()
  }
}

export const emojiPlugin = new Plugin<SuggestState>({
  key: emojiKey,
  state: {
    init: () => CLOSED,
    apply: (tr, prev, _old, state) => next(tr, prev, state),
  },
  view: (view) => new ListView(view),
  props: {
    handleKeyDown(view, e) {
      const st = emojiKey.getState(view.state)!
      if (e.ctrlKey || e.altKey || e.metaKey) return false
      if (!st.open) {
        // Esc behind `:abc` opens the list
        if (e.key !== 'Escape') return false
        const q = emojiQuery(view.state)
        if (!q || !q.query || !suggestEmoji(q.query, 1).length) return false
        view.dispatch(view.state.tr.setMeta(emojiKey, { open: true }))
        return true
      }
      const move = (d: number) => view.dispatch(view.state.tr.setMeta(emojiKey, { index: st.index + d }))
      switch (e.key) {
        case 'ArrowDown':
          move(1)
          return true
        case 'ArrowUp':
          move(-1)
          return true
        case 'Enter':
        case 'Tab':
          if (e.shiftKey) return false
          return acceptEmoji(view, st.items[st.index])
        case 'Escape':
          view.dispatch(view.state.tr.setMeta(emojiKey, { close: true }))
          return true
      }
      return false
    },
    handleDOMEvents: {
      blur(view) {
        if (emojiKey.getState(view.state)?.open) view.dispatch(view.state.tr.setMeta(emojiKey, { close: true }))
        return false
      },
    },
  },
})
