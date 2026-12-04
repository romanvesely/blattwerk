// Search and replace in the document. Searches the source text of every textblock
// (hidden markdown characters are plain text in the block), so a hit may span markup.
// Hits are inline decorations `md-search-hit`; the current one also `md-search-select`.

import { Plugin, PluginKey, TextSelection, type EditorState, type Transaction } from 'prosemirror-state'
import { Decoration, DecorationSet, type EditorView } from 'prosemirror-view'
import type { Node } from 'prosemirror-model'
import { closeHistory } from 'prosemirror-history'

export interface SearchOptions {
  caseSensitive: boolean
  wholeWord: boolean
  regex: boolean
}

export interface SearchMatch {
  from: number
  to: number
  /** regex groups of the hit (index 0 = whole hit), for `$1` in the replacement */
  groups: (string | undefined)[]
  named?: Record<string, string>
}

export const defaultOptions: SearchOptions = { caseSensitive: false, wholeWord: false, regex: false }

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Compiled pattern, or an error message key for an invalid regular expression. */
export function compile(query: string, o: SearchOptions): RegExp | { error: string } | null {
  if (!query) return null
  let src = o.regex ? query : escapeRe(query)
  if (o.wholeWord) src = `(?<![\\p{L}\\p{N}_])(?:${src})(?![\\p{L}\\p{N}_])`
  try {
    return new RegExp(src, 'gu' + (o.caseSensitive ? '' : 'i'))
  } catch (e) {
    return { error: (e as Error).message }
  }
}

export function findMatches(doc: Node, query: string, o: SearchOptions): SearchMatch[] | { error: string } {
  const re = compile(query, o)
  if (!re) return []
  if ('error' in re) return re
  const out: SearchMatch[] = []
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true
    const text = node.textContent
    const start = pos + 1
    re.lastIndex = 0
    let m: RegExpExecArray | null
    while ((m = re.exec(text))) {
      if (m[0] === '') {
        re.lastIndex++
        continue
      }
      // string indices count UTF-16 units, so do document positions
      out.push({ from: start + m.index, to: start + m.index + m[0].length, groups: [...m], named: m.groups })
    }
    return false
  })
  return out
}

/** Replacement text for one hit: `$1`, `$&`, `$$`, `$<name>` in regex mode, literal otherwise. */
export function expand(m: SearchMatch, replacement: string, regex: boolean): string {
  if (!regex) return replacement
  return replacement.replace(/\$(\$|&|\d{1,2}|<([^>]*)>)/g, (all, k: string, name?: string) => {
    if (k === '$') return '$'
    if (k === '&') return m.groups[0] ?? ''
    if (name !== undefined) return m.named?.[name] ?? ''
    const i = Number(k)
    return i < m.groups.length ? (m.groups[i] ?? '') : all
  })
}

export interface SearchState {
  query: string
  options: SearchOptions
  matches: SearchMatch[]
  /** index into matches, -1 for none */
  current: number
  error?: string
}

export const searchKey = new PluginKey<SearchState>('search')
const empty: SearchState = { query: '', options: defaultOptions, matches: [], current: -1 }

type Meta = { query: string; options: SearchOptions; from?: number } | { current: number }

function compute(doc: Node, query: string, options: SearchOptions, near: number): SearchState {
  const r = findMatches(doc, query, options)
  if ('error' in r) return { query, options, matches: [], current: -1, error: r.error }
  let current = r.findIndex((m) => m.from >= near)
  if (current < 0 && r.length) current = 0
  return { query, options, matches: r, current }
}

export function searchPlugin() {
  return new Plugin<SearchState>({
    key: searchKey,
    state: {
      init: () => empty,
      apply(tr, prev) {
        const meta = tr.getMeta(searchKey) as Meta | undefined
        if (meta && 'query' in meta) return compute(tr.doc, meta.query, meta.options, meta.from ?? tr.selection.from)
        if (meta) return { ...prev, current: meta.current }
        if (tr.docChanged && prev.query) {
          const at = prev.matches[prev.current]?.from
          return compute(tr.doc, prev.query, prev.options, at !== undefined ? tr.mapping.map(at) : tr.selection.from)
        }
        return prev
      },
    },
    props: {
      decorations(state) {
        const s = searchKey.getState(state)
        if (!s || !s.matches.length) return null
        return DecorationSet.create(
          state.doc,
          s.matches.map((m, i) =>
            Decoration.inline(m.from, m.to, { class: i === s.current ? 'md-search-hit md-search-select' : 'md-search-hit' }),
          ),
        )
      },
    },
  })
}

export const getSearch = (state: EditorState) => searchKey.getState(state) ?? empty

/** Set query and options; the current hit becomes the first one at or after `from` (default: cursor). */
export function setSearch(view: EditorView, query: string, options: SearchOptions, from?: number) {
  view.dispatch(view.state.tr.setMeta(searchKey, { query, options, from } satisfies Meta))
}

export const clearSearch = (view: EditorView) => setSearch(view, '', defaultOptions)

/** Make hit `index` current and select it (this also unfolds hidden markdown inside it). */
export function goTo(view: EditorView, index: number) {
  const s = getSearch(view.state)
  if (!s.matches.length) return
  const i = ((index % s.matches.length) + s.matches.length) % s.matches.length
  const m = s.matches[i]
  const tr = view.state.tr
    .setMeta(searchKey, { current: i } satisfies Meta)
    .setSelection(TextSelection.create(view.state.doc, m.from, m.to))
    .scrollIntoView()
  view.dispatch(tr)
}

export const findNext = (view: EditorView) => goTo(view, getSearch(view.state).current + 1)
export const findPrev = (view: EditorView) => goTo(view, getSearch(view.state).current - 1)

function replaceTr(tr: Transaction, s: SearchState, m: SearchMatch, replacement: string) {
  const text = expand(m, replacement, s.options.regex)
  return text ? tr.replaceWith(m.from, m.to, tr.doc.type.schema.text(text)) : tr.delete(m.from, m.to)
}

/** Replace the current hit, then move on to the next one. */
export function replaceCurrent(view: EditorView, replacement: string) {
  const s = getSearch(view.state)
  const m = s.matches[s.current]
  if (!m) return false
  const tr = replaceTr(closeHistory(view.state.tr), s, m, replacement)
  // after the replacement the next hit is the first one at or after the end of the new text
  tr.setMeta(searchKey, { query: s.query, options: s.options, from: tr.mapping.map(m.to) } satisfies Meta)
  view.dispatch(tr)
  const n = getSearch(view.state)
  if (n.matches.length) goTo(view, n.current)
  return true
}

/** Replace every hit in one transaction: one undo step. Returns the count. */
export function replaceAll(view: EditorView, replacement: string) {
  const s = getSearch(view.state)
  if (!s.matches.length) return 0
  const tr = closeHistory(view.state.tr)
  // back to front keeps the earlier positions valid
  for (let i = s.matches.length - 1; i >= 0; i--) replaceTr(tr, s, s.matches[i], replacement)
  view.dispatch(tr)
  view.dispatch(closeHistory(view.state.tr))
  return s.matches.length
}
