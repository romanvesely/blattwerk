import { Plugin, TextSelection, type Command, type EditorState, type Transaction } from 'prosemirror-state'
import type { Node } from 'prosemirror-model'
import { schema } from './schema'
import { parseInline, walkSpans, type InlineKind, type InlineSpan } from './inline'
import { headingRange, inlineRange } from './decorations'
import type { Session, Style } from './parse'
import { prefs } from './nodes/options'
import { atxOpen } from './nodes/heading-rule'

/** The innermost span of `kind` around [from, to) in the textblock, offsets relative to the block. */
function spanAround(node: Node, kind: InlineKind, from: number, to: number, session: Session): InlineSpan | null {
  const range = inlineRange(node)
  if (!range) return null
  let found: InlineSpan | null = null
  walkSpans(parseInline(node.textContent, range[0], range[1], session.refs), (s) => {
    if (s.kind === kind && s.from <= from && s.to >= to) found = s
  })
  return found
}

export type InlineToggle = 'strong' | 'em' | 'strike' | 'code'

const isWordChar = (c: string | undefined) => !!c && /[\p{L}\p{N}_]/u.test(c)

/** The selection, or without one the word around the cursor (offsets in the block). */
function targetRange(text: string, from: number, to: number): [number, number] {
  if (from !== to) return [from, to]
  let a = from
  let b = to
  while (a > 0 && isWordChar(text[a - 1])) a--
  while (b < text.length && isWordChar(text[b])) b++
  return [a, b]
}

/** Ctrl+B / Ctrl+I / Ctrl+Shift+` / Alt+Shift+5: remove the surrounding markup, or wrap the selection (or the word at the cursor), or insert a pair. */
export function toggleInline(kind: InlineToggle, session: Session): Command {
  return (state, dispatch) => {
    const { $from, $to, from, to } = state.selection
    if (!$from.sameParent($to) || !$from.parent.isTextblock || $from.parent.type.spec.code) return false
    const start = $from.start()
    const span = spanAround($from.parent, kind, from - start, to - start, session)
    if (dispatch) {
      const tr = state.tr
      if (span) {
        tr.delete(start + span.close[0], start + span.close[1])
        tr.delete(start + span.open[0], start + span.open[1])
      } else {
        const mark = { strong: session.style.strong, em: session.style.em, strike: '~~', code: '`' }[kind]
        const [a, b] = targetRange($from.parent.textContent, from - start, to - start)
        tr.insertText(mark, start + b)
        tr.insertText(mark, start + a)
        tr.setSelection(TextSelection.create(tr.doc, start + a + mark.length, start + b + mark.length))
      }
      dispatch(tr.scrollIntoView())
    }
    return true
  }
}

/** Ctrl+U: `<u>…</u>` around the selection or word, or away again. */
export const toggleUnderline: Command = (state, dispatch) => {
  const { $from, $to, from, to } = state.selection
  if (!$from.sameParent($to) || !$from.parent.isTextblock || $from.parent.type.spec.code) return false
  const start = $from.start()
  const text = $from.parent.textContent
  const [a, b] = targetRange(text, from - start, to - start)
  if (dispatch) {
    const tr = state.tr
    if (text.slice(a - 3, a) === '<u>' && text.slice(b, b + 4) === '</u>') {
      tr.delete(start + b, start + b + 4)
      tr.delete(start + a - 3, start + a)
    } else {
      tr.insertText('</u>', start + b)
      tr.insertText('<u>', start + a)
      tr.setSelection(TextSelection.create(tr.doc, start + a + 3, start + b + 3))
    }
    dispatch(tr.scrollIntoView())
  }
  return true
}

/** Ctrl+K: the selection becomes link text `[…]()`, the cursor waits for the address. */
export const insertLink: Command = (state, dispatch) => {
  const { $from, $to, from, to } = state.selection
  if (!$from.sameParent($to) || !$from.parent.isTextblock || $from.parent.type.spec.code) return false
  if (dispatch) {
    const tr = state.tr.insertText('](', to).insertText(')', to + 2).insertText('[', from)
    tr.setSelection(TextSelection.create(tr.doc, to + 3))
    dispatch(tr.scrollIntoView())
  }
  return true
}

const isHeadable = (n: Node) => n.type === schema.nodes.paragraph || n.type === schema.nodes.heading

/** Ctrl+1..6 (heading level) and Ctrl+0 (paragraph). */
export function setHeading(level: number, style?: Pick<Style, 'heading'>): Command {
  return (state, dispatch) => {
    const { $from } = state.selection
    const node = $from.parent
    if (!isHeadable(node)) return false
    if (dispatch) {
      const start = $from.start()
      const text = node.textContent
      const tr = state.tr
      let prefixEnd = 0
      if (node.type === schema.nodes.heading && !node.attrs.setext) prefixEnd = headingRange(text)?.open[1] ?? 0
      const pos = $from.before()
      // underlined (levels 1 and 2): a setext heading stays one, a paragraph follows the style
      const setext =
        level > 0 && level <= 2 && text.trim() !== '' &&
        (node.type === schema.nodes.heading ? !!node.attrs.setext : (style?.heading ?? prefs.markdown.headingStyle) === 'setext')
      if (setext) {
        const ch = level === 1 ? '=' : '-'
        const old = node.type === schema.nodes.heading ? (node.attrs.setext as string | null) : null
        const width = Math.max(3, ...text.split('\n').map((l) => [...l.trim()].length))
        const underline = old ? old.replace(/[=-]/g, ch) : ch.repeat(width)
        tr.setNodeMarkup(pos, schema.nodes.heading, { sid: node.attrs.sid, level, setext: underline })
      } else if (level === 0) {
        tr.delete(start, start + prefixEnd)
        tr.setNodeMarkup(pos, schema.nodes.paragraph, { sid: node.attrs.sid })
      } else {
        tr.replaceWith(start, start + prefixEnd, schema.text('#'.repeat(level) + ' '))
        tr.setNodeMarkup(pos, schema.nodes.heading, { sid: node.attrs.sid, level, setext: null })
      }
      dispatch(tr.scrollIntoView())
    }
    return true
  }
}

/** Ctrl+= raises a heading one level (towards h1), Ctrl+- lowers it (towards h6). */
export function shiftHeading(delta: -1 | 1): Command {
  return (state, dispatch) => {
    const node = state.selection.$from.parent
    if (node.type !== schema.nodes.heading) return false
    return setHeading(Math.min(6, Math.max(1, node.attrs.level + delta)))(state, dispatch)
  }
}

/** Keeps node types in line with the text: "## x" is a heading, a heading without "#" a paragraph. */
export const headingSync = new Plugin({
  appendTransaction(trs, _old, state: EditorState): Transaction | null {
    if (!trs.some((t) => t.docChanged)) return null
    let tr: Transaction | null = null
    state.doc.descendants((node, pos) => {
      if (!node.isTextblock) return true
      if (!isHeadable(node) || node.attrs.setext) return false
      const text = node.textContent
      const h = !text.includes('\n') ? atxOpen().exec(text) : null
      const level = h ? h[1].length : 0
      const current = node.type === schema.nodes.heading ? node.attrs.level : 0
      if (level !== current) {
        tr ??= state.tr
        tr.setNodeMarkup(
          pos,
          level ? schema.nodes.heading : schema.nodes.paragraph,
          level ? { sid: node.attrs.sid, level, setext: null } : { sid: node.attrs.sid },
        )
      }
      return false
    })
    return tr
  },
})
