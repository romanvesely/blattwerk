// Typing help in text blocks: auto-pair and smart punctuation while typing.
//
// Auto-pair: an opening bracket or quote gets its closing one when the next character is a
// space, the end or a closing character; `'` and `"` not right after a letter (don't). The
// closing character the editor added is remembered: typing it again steps over it, Backspace
// between an empty pair removes both. With a selection the characters wrap it. Markdown pairs
// (`*`, `_`, `` ` ``) only with autoPairMarkdown; `~`, `=`, `$`, `^` only wrap a selection.
// Code blocks have CodeMirror's own handling; inside inline code and math brackets pair too,
// quotes there stay ASCII.

import { Plugin, PluginKey, TextSelection, type EditorState, type Transaction } from 'prosemirror-state'
import type { EditorView } from 'prosemirror-view'
import { prefs } from './nodes/options'
import { dashFor, dashRun, docLang, escapedAt, plainAt, quotePair, smartModes, smartQuote } from './smart'

const BRACKETS: Record<string, string> = { '(': ')', '[': ']', '{': '}', '"': '"', "'": "'" }
const MD_PAIR = new Set(['*', '_', '`'])
const MD_WRAP = new Set(['~', '=', '$', '^'])
/** Pairs Backspace removes together when empty. */
const EMPTY_PAIRS = ['()', '[]', '{}', '""', "''", '„“', '“”', '‚‘', '‘’']
const MD_EMPTY = ['**', '__', '``']

const WORD = /[\p{L}\p{N}]/u
/** A closing character may be added before this one. */
const pairsBefore = (next: string | undefined) => next === undefined || /[\s)\]}"'.,;:!?“”‘’»]/.test(next)

/** A closing character the editor added: at `pos`, its opener at `open`, typed as `typed`. */
interface Closer {
  open: number
  pos: number
  char: string
  typed: string
}

export const typingKey = new PluginKey<Closer[]>('typing')

const charAt = (state: EditorState, pos: number) => (pos >= 0 && pos < state.doc.content.size ? state.doc.textBetween(pos, pos + 1) : '')

function track(tr: Transaction, c: Closer) {
  const list = (tr.getMeta(typingKey) as Closer[] | undefined) ?? []
  tr.setMeta(typingKey, [...list, c])
}

/** Insert `open` + `close` at `pos`, cursor between; the closer is remembered. */
function insertPair(tr: Transaction, pos: number, open: string, close: string, typed: string) {
  tr.insertText(open + close, pos, pos)
  tr.setSelection(TextSelection.create(tr.doc, pos + open.length))
  track(tr, { open: pos, pos: pos + open.length, char: close, typed })
}

function closerAt(state: EditorState, pos: number, typed?: string): Closer | undefined {
  return typingKey.getState(state)?.find((c) => c.pos === pos && (typed === undefined || c.typed === typed))
}

function textInput(view: EditorView, from: number, to: number, ch: string): boolean {
  if (ch.length !== 1) return false
  const { state } = view
  const $from = state.doc.resolve(from)
  const parent = $from.parent
  if (!parent.isTextblock || parent.type.spec.code || !$from.sameParent(state.doc.resolve(to))) return false
  const ed = prefs.editor
  const text = parent.textContent
  const offset = $from.parentOffset
  const escaped = escapedAt(text, offset)
  const modes = smartModes()
  const smartQuotes = modes.quotes === 'typing'
  const smartDashes = modes.dashes === 'typing'
  const q = () => quotePair(docLang(state.doc))

  if (from !== to) {
    // wrap the selection
    const md = ed.autoPairMarkdown && (MD_PAIR.has(ch) || MD_WRAP.has(ch))
    if (escaped || !(md || (ed.autoPairBrackets && BRACKETS[ch]))) return false
    let open = ch
    let close = BRACKETS[ch] ?? ch
    if (smartQuotes && (ch === '"' || ch === "'") && plainAt(parent, offset)) [open, close] = ch === '"' ? q().double : q().single
    const tr = state.tr.insertText(close, to, to).insertText(open, from, from)
    tr.setSelection(TextSelection.create(tr.doc, from + open.length, to + open.length))
    view.dispatch(tr.scrollIntoView())
    return true
  }

  const tr = state.tr
  let pos = from
  let before = text.slice(0, offset)
  const after = text.slice($from.parentOffset)
  let changed = false

  if (smartDashes && !escaped) {
    // `...` becomes `…` at once
    if (ch === '.' && /(^|[^.])\.\.$/.test(before) && !escapedAt(before, before.length - 2) && plainAt(parent, offset - 2)) {
      tr.insertText('…', pos - 2, pos)
      view.dispatch(tr.scrollIntoView())
      return true
    }
    // `--` / `---` become a dash with the next character
    const run = dashRun(before, ch)
    if (run && plainAt(parent, offset - run)) {
      tr.insertText(dashFor(run), pos - run, pos)
      pos -= run - 1
      before = before.slice(0, -run) + dashFor(run)
      changed = true
    }
  }

  const prev = before ? before[before.length - 1] : undefined
  const next = after ? after[0] : undefined
  const closer = closerAt(state, from)

  // a space in an empty Markdown pair drops the closer (`* ` starts a list)
  if (ch === ' ' && closer && MD_PAIR.has(closer.char) && closer.open === from - 1 && !changed) {
    view.dispatch(state.tr.delete(from, from + 1))
    return false
  }

  // step over the closer the editor added (an empty `*|*` nests instead: `**|**`)
  const nests = closer && MD_PAIR.has(ch) && closer.char === ch && closer.open === from - 1 && ch !== '`'
  if (closer && closer.typed === ch && !nests) {
    tr.insertText(closer.char, pos, pos + 1)
    tr.setSelection(TextSelection.create(tr.doc, pos + 1))
    view.dispatch(tr.scrollIntoView())
    return true
  }

  // `[ ` in a list item became a task marker and the cursor jumped behind it: the `]` is already there
  const passed = closerAt(state, from - 1, ch)
  if (passed && ch === ']' && !changed && $from.depth >= 2 && $from.node(-1).type.name === 'list_item' && /^\[[ xX]\]$/.test(before)) {
    view.dispatch(state.tr.insertText(ch, from - 1, from).scrollIntoView())
    return true
  }

  if ((ch === '"' || ch === "'") && smartQuotes && !escaped && plainAt(parent, offset)) {
    const pairQ = ch === '"' ? q().double : q().single
    const r = smartQuote(ch, before, next, q())
    if (r.open && ed.autoPairBrackets && pairsBefore(next)) insertPair(tr, pos, r.char, pairQ[1], ch)
    else tr.insertText(r.char, pos, pos)
    view.dispatch(tr.scrollIntoView())
    return true
  }

  const quote = ch === '"' || ch === "'"
  if (!escaped && ed.autoPairBrackets && BRACKETS[ch] && pairsBefore(next) && !(quote && prev && WORD.test(prev))) {
    insertPair(tr, pos, ch, BRACKETS[ch], BRACKETS[ch])
    view.dispatch(tr.scrollIntoView())
    return true
  }

  if (!escaped && ed.autoPairMarkdown && MD_PAIR.has(ch) && pairsBefore(next)) {
    // `**` in an empty pair nests; not after a letter (snake_case, closing by hand) or the same character (``` fences)
    if (nests || prev === undefined || !(WORD.test(prev) || prev === ch)) {
      insertPair(tr, pos, ch, ch, ch)
      view.dispatch(tr.scrollIntoView())
      return true
    }
  }

  if (!changed) return false
  tr.insertText(ch, pos, pos)
  view.dispatch(tr.scrollIntoView())
  return true
}

/** Backspace between an empty pair removes both characters. */
function backspace(view: EditorView, event: KeyboardEvent): boolean {
  if (event.key !== 'Backspace' || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return false
  const { state } = view
  const { empty, $from, from } = state.selection
  if (!empty || !$from.parent.isTextblock || $from.parent.type.spec.code) return false
  const text = $from.parent.textContent
  const o = $from.parentOffset
  const pair = text.slice(o - 1, o + 1)
  if (o < 1 || pair.length !== 2 || escapedAt(text, o - 1)) return false
  const ed = prefs.editor
  if (!((ed.autoPairBrackets && EMPTY_PAIRS.includes(pair)) || (ed.autoPairMarkdown && MD_EMPTY.includes(pair)))) return false
  view.dispatch(state.tr.delete(from - 1, from + 1).scrollIntoView())
  return true
}

export const typingPlugin = new Plugin<Closer[]>({
  key: typingKey,
  state: {
    init: () => [],
    apply(tr, list, _old, state) {
      const added = (tr.getMeta(typingKey) as Closer[] | undefined) ?? []
      if (!tr.docChanged && !tr.selectionSet && !added.length) return list
      const { $head } = state.selection
      const start = $head.start()
      const end = $head.end()
      // a closer that was typed over or deleted is gone
      const mapped = tr.docChanged
        ? list.flatMap((c) => {
            const r = tr.mapping.mapResult(c.pos, 1)
            return r.deletedAfter ? [] : [{ ...c, open: tr.mapping.map(c.open, 1), pos: r.pos }]
          })
        : list
      // keep closers that are still there, in the block with the cursor
      const keep = mapped
        .filter((c) => !added.some((a) => a.pos === c.pos))
        .concat(added)
        .filter((c) => c.pos >= start && c.pos < end && c.open < c.pos && charAt(state, c.pos) === c.char)
      return keep.length === list.length && keep.every((c, i) => c === list[i]) ? list : keep
    },
  },
  props: {
    handleTextInput: textInput,
    handleKeyDown: backspace,
  },
})
