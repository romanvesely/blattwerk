// Inline HTML while typing: the `>` that completes an opening inline tag (`<kbd>`, `<span
// style=…>`) adds the closing tag behind the cursor. Typing `<` and `/` right in front of that added
// closing tag steps over it (the cursor lands behind the whole tag); what follows is typed as usual.
// Typing the closing tag in full therefore gives `<kbd>Ctrl</kbd>kbd>`.

import { Plugin, PluginKey, TextSelection } from 'prosemirror-state'
import { parseInline } from './inline'
import { LIVE_TAGS } from './decorations'

/** Start of the added closing tag and how many of its characters were stepped over. */
type Pending = { pos: number; step: number; len: number } | null

const key = new PluginKey<Pending>('htmlClose')

export const htmlClosePlugin = new Plugin<Pending>({
  key,
  state: {
    init: () => null,
    apply(tr, value) {
      const meta = tr.getMeta(key)
      if (meta !== undefined) return meta as Pending
      if (!value || !tr.docChanged) return value
      // typing between the tags keeps the added closing tag in view; a half stepped one ends
      return value.step ? null : { ...value, pos: tr.mapping.map(value.pos, 1) }
    },
  },
  props: {
    handleTextInput(view, from, to, text) {
      const { state } = view
      if (from !== to || text.length !== 1) return false
      const $from = state.doc.resolve(from)
      const block = $from.parent
      if (!block.isTextblock || block.type.spec.code) return false
      const pending = key.getState(state)
      // step over `<` and `/` of the added closing tag
      if (pending && (text === '<' || text === '/') && from === pending.pos + pending.step) {
        const expected = '</'[pending.step]
        if (pending.step < 2 && text === expected && state.doc.textBetween(pending.pos, Math.min(pending.pos + 2, state.doc.content.size)) === '</') {
          const next: Pending = pending.step === 0 ? { ...pending, step: 1 } : null
          const to = pending.step === 0 ? from + 1 : Math.min(pending.pos + pending.len, state.doc.content.size)
          view.dispatch(state.tr.setSelection(TextSelection.create(state.doc, to)).setMeta(key, next))
          return true
        }
      }
      if (text !== '>') return false
      const offset = $from.parentOffset
      const before = block.textBetween(0, offset, '\n', '\n')
      const m = /<([A-Za-z][A-Za-z0-9-]*)(?:\s[^<>]*)?$/.exec(before)
      if (!m || before.endsWith('/')) return false
      const tag = m[1].toLowerCase()
      if (!LIVE_TAGS.has(tag)) return false
      // only a real tag: not escaped, not in code (the inline parser decides)
      const after = block.textBetween(offset, block.content.size, '\n', '\n')
      const line = before + '>' + after
      const start = offset - m[0].length
      let isTag = false
      const visit = (spans: ReturnType<typeof parseInline>) => {
        for (const s of spans) {
          if (s.kind === 'html' && s.from === start && s.to === offset + 1) isTag = true
          visit(s.children)
        }
      }
      visit(parseInline(line))
      if (!isTag) return false
      const tr = state.tr.insertText('></' + m[1] + '>', from, to)
      tr.setSelection(TextSelection.create(tr.doc, from + 1)).setMeta(key, { pos: from + 1, step: 0, len: m[1].length + 3 })
      view.dispatch(tr)
      return true
    },
  },
})
