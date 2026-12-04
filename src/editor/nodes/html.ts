// HTML block: rendered as its own block (cleaned with DOMPurify: no scripts, no
// class/id/data-* in the editor), with the cursor inside it shows its source.
// A block that is only a comment shows as a dimmed comment block.

import type { Node } from 'prosemirror-model'
import { Plugin, TextSelection, type Command } from 'prosemirror-state'
import type { Decoration, EditorView, NodeView } from 'prosemirror-view'
import DOMPurify from 'dompurify'
import { cid } from '../schema'
import { t } from '../../i18n'

/** Block tag names of CommonMark HTML blocks (kinds 1 and 6): typed alone plus Enter, they get their closing tag. */
const BLOCK_TAGS = new Set(
  ('address article aside base basefont blockquote body caption center col colgroup dd details dialog dir div dl dt ' +
    'fieldset figcaption figure footer form frame frameset h1 h2 h3 h4 h5 h6 head header hr html iframe legend li link ' +
    'main menu menuitem nav noframes ol optgroup option p param search section summary table tbody td tfoot th thead ' +
    'title tr track ul pre script style textarea').split(' '),
)

const COMMENT_ONLY = /^\s*<!--[\s\S]*?-->\s*$/

/** Source of an HTML block made safe for display. `resolve` turns relative media paths into URLs. */
export function cleanHtml(source: string, resolve?: (src: string) => string): DocumentFragment {
  const frag = DOMPurify.sanitize(source, {
    RETURN_DOM_FRAGMENT: true,
    FORBID_ATTR: ['class', 'id'],
    ALLOW_DATA_ATTR: false,
    FORBID_TAGS: ['script', 'style', 'link', 'meta', 'base'],
  }) as DocumentFragment
  if (resolve) {
    for (const el of frag.querySelectorAll<HTMLElement>('img[src], video[src], audio[src], source[src]')) {
      const src = el.getAttribute('src')!
      if (!/^[a-z][a-z0-9+.-]*:/i.test(src)) el.setAttribute('src', resolve(src))
    }
  }
  return frag
}

type Resolver = () => ((src: string) => string) | undefined

export function htmlBlockView(getResolver: Resolver) {
  return (node: Node, view: EditorView, getPos: () => number | undefined, decorations: readonly Decoration[]): NodeView => {
    const dom = document.createElement('div')
    dom.className = 'md-htmlblock md-rawblock md-end-block'
    dom.setAttribute('cid', cid())
    dom.setAttribute('mdtype', 'html_block')
    dom.setAttribute('spellcheck', 'false')
    const tip = document.createElement('div')
    tip.className = 'md-rawblock-tooltip md-rawblock-control'
    tip.setAttribute('contenteditable', 'false')
    const name = document.createElement('span')
    name.className = 'md-rawblock-tooltip-name'
    name.textContent = 'HTML'
    const ok = document.createElement('span')
    ok.className = 'md-rawblock-tooltip-btn md-rawblock-tooltip-ok-btn'
    ok.title = t('renderer.html.done')
    ok.textContent = '✓'
    ok.addEventListener('mousedown', (e) => {
      e.preventDefault()
      const pos = getPos()
      if (pos === undefined) return
      const after = pos + node.nodeSize
      const sel = TextSelection.findFrom(view.state.doc.resolve(after), 1, true)
      const tr = view.state.tr
      if (sel) tr.setSelection(sel)
      else {
        tr.insert(after, view.state.schema.nodes.paragraph.create())
        tr.setSelection(TextSelection.create(tr.doc, after + 1))
      }
      view.dispatch(tr.scrollIntoView())
      view.focus()
    })
    tip.append(name, ok)
    const panel = document.createElement('div')
    panel.className = 'md-htmlblock-panel'
    const src = document.createElement('pre')
    src.className = 'md-htmlblock-src'
    panel.appendChild(src)
    const shown = document.createElement('div')
    shown.className = 'md-htmlblock-container md-rawblock-container'
    shown.setAttribute('contenteditable', 'false')
    shown.tabIndex = -1
    shown.addEventListener('mousedown', (e) => {
      // links and form parts inside stay usable; anywhere else opens the source
      if ((e.target as HTMLElement).closest('a[href], summary, input, button, select, textarea, video, audio')) return
      e.preventDefault()
      const pos = getPos()
      if (pos === undefined) return
      view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, pos + 1 + node.content.size)))
      view.focus()
    })
    dom.append(tip, panel, shown)

    let drawn: string | null = null
    const draw = () => {
      const text = node.textContent
      if (text === drawn) return
      drawn = text
      shown.textContent = ''
      dom.classList.toggle('md-htmlblock-comment', COMMENT_ONLY.test(text))
      if (COMMENT_ONLY.test(text)) {
        const c = document.createElement('span')
        c.className = 'md-comment'
        c.textContent = text
        shown.appendChild(c)
      } else {
        shown.appendChild(cleanHtml(text, getResolver()))
        // nothing visible (closing tag alone, removed script): the source stands in, dimmed
        if (!shown.textContent!.trim() && !shown.querySelector('img, video, audio, hr, br, input, table, svg, canvas, iframe')) {
          shown.textContent = ''
          const raw = document.createElement('span')
          raw.className = 'md-htmlblock-raw'
          raw.textContent = text
          shown.appendChild(raw)
        }
      }
    }
    const sync = (ds: readonly Decoration[]) => {
      const editing = ds.some((d) => (d as unknown as { spec: { focus?: boolean } }).spec.focus) || node.content.size === 0
      dom.classList.toggle('md-rawblock-on-edit', editing)
      draw()
    }
    sync(decorations)
    return {
      dom,
      contentDOM: src,
      update(next, ds) {
        if (next.type !== node.type) return false
        node = next
        sync(ds)
        return true
      },
      stopEvent: (e) => !src.contains(e.target as globalThis.Node) && e.type !== 'keydown',
      ignoreMutation: (m) => m.type !== 'selection' && !src.contains(m.target),
    }
  }
}

/** `<div>` (any block tag) + Enter: an HTML block with the closing tag and an indented line for the cursor. */
export const enterHtml: Command = (state, dispatch) => {
  const { $from, empty } = state.selection
  const T = state.schema.nodes
  if (!empty || $from.parent.type !== T.paragraph || $from.parentOffset !== $from.parent.content.size) return false
  const text = $from.parent.textContent
  const tag = /^<([a-zA-Z][a-zA-Z0-9-]*)(?:\s[^<>]*)?>$/.exec(text)
  const comment = COMMENT_ONLY.test(text) && !text.includes('\n')
  if (!comment && !(tag && BLOCK_TAGS.has(tag[1].toLowerCase()))) return false
  if (dispatch) {
    const pos = $from.before()
    const tr = state.tr
    if (comment) {
      tr.replaceWith(pos, $from.after(), [T.html_block.create(null, state.schema.text(text)), T.paragraph.create()])
      tr.setSelection(TextSelection.create(tr.doc, pos + text.length + 3))
    } else {
      const body = `${text}\n    \n</${tag![1]}>`
      tr.replaceWith(pos, $from.after(), T.html_block.create(null, state.schema.text(body)))
      tr.setSelection(TextSelection.create(tr.doc, pos + 1 + text.length + 5))
    }
    dispatch(tr.scrollIntoView())
  }
  return true
}

/** Menu: an empty HTML block after the block at the cursor. */
export const insertHtml: Command = (state, dispatch) => {
  const { $from } = state.selection
  if (dispatch) {
    const pos = $from.depth ? $from.after(1) : state.doc.content.size
    const tr = state.tr.insert(pos, state.schema.nodes.html_block.create())
    tr.setSelection(TextSelection.create(tr.doc, pos + 1))
    dispatch(tr.scrollIntoView())
  }
  return true
}

/** Up/Down at the edge of a block steps into a neighbouring HTML block, whose source is hidden. */
export const htmlArrows = new Plugin({
  props: {
    handleKeyDown(view, e) {
      if ((e.key !== 'ArrowUp' && e.key !== 'ArrowDown') || e.shiftKey || e.ctrlKey || e.altKey || e.metaKey) return false
      const dir = e.key === 'ArrowUp' ? -1 : 1
      const { $from, empty } = view.state.selection
      if (!empty || !$from.parent.isTextblock) return false
      const at = dir < 0 ? $from.before() : $from.after()
      const next = TextSelection.findFrom(view.state.doc.resolve(at), dir, true)
      if (!next || next.$from.parent.type.name !== 'html_block') return false
      try {
        if (!view.endOfTextblock(dir < 0 ? 'up' : 'down')) return false
      } catch {
        // no layout (tests): the cursor counts as being at the edge
      }
      const target = dir < 0 ? next.$from.end() : next.$from.start()
      view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, target)).scrollIntoView())
      return true
    },
  },
})
