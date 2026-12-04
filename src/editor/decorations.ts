// Shows inline markdown as formatting: markup characters stay in the text and are
// wrapped in span.md-meta, hidden unless the cursor touches their span.
//
// ProseMirror wraps every text piece separately and nests overlapping inline
// decorations by start position, which would put markup outside its pair span.
// So the block text is cut into segments at every boundary, and each segment gets
// one decoration per covering layer, inserted innermost first (ProseMirror keeps
// insertion order for identical ranges). Resulting DOM:
// `span.md-pair-s > span.md-meta.md-before + strong + span.md-meta.md-after`,
// nested pairs inside the element, every plain run its own `span.md-plain`, and all
// inline parts carry the attribute `md-inline`.

import { Plugin, PluginKey, type EditorState } from 'prosemirror-state'
import { Decoration, DecorationSet, type EditorView } from 'prosemirror-view'
import type { Node } from 'prosemirror-model'
import { schema } from './schema'
import { parseInline, type InlineSpan, type Refs } from './inline'
import { inlineMath } from './render/inline-math'
import { defLayers, footnoteInfo, footnoteRefs, linkDefLayers, refDecos, reverseArea, FOOTNOTE_DEF } from './nodes/footnote'
import { alertTitle, alertType } from './nodes/alert'
import { atxOpen } from './nodes/heading-rule'
import { prefs } from './nodes/options'
import { imageOnlyDeco, imageOnlyParagraph, imageStateClass, imageWidgetDeco, inlineImgTag, setImageRefresh, type ImageWidget } from './nodes/image'

const TAG: Partial<Record<InlineSpan['kind'], string>> = {
  strong: 'strong', em: 'em', strike: 'del', code: 'code', link: 'a', autolink: 'a', url: 'a',
  sub: 'sub', sup: 'sup', mark: 'mark',
}

/** Classes of the span around an inline element (markup included). */
const WRAPPER: Partial<Record<InlineSpan['kind'], string>> = {
  strong: 'md-pair-s', em: 'md-pair-s', strike: 'md-pair-s', code: 'md-pair-s',
  link: 'md-link md-meta-i-c', autolink: 'md-link', url: 'md-link', image: 'md-image',
  sub: 'md-pair-s', sup: 'md-pair-s', mark: 'md-pair-s',
}

/** Inline HTML elements drawn live between their tags; other tags stay source. */
export const LIVE_TAGS = new Set([
  'span', 'kbd', 'u', 'b', 'i', 'em', 'strong', 's', 'strike', 'del', 'ins', 'mark', 'sub', 'sup', 'small', 'big',
  'abbr', 'cite', 'code', 'var', 'samp', 'dfn', 'q', 'ruby', 'rt', 'rp', 'rb', 'font', 'a', 'bdi', 'bdo', 'time', 'tt',
])
/** Attributes the live element keeps (no events, no ids or classes that could hit theme or app rules). */
const LIVE_ATTRS = new Set(['style', 'title', 'lang', 'dir', 'color', 'face', 'size', 'href'])

const OPEN_TAG = /^<([A-Za-z][A-Za-z0-9-]*)([^>]*?)\/?>$/
const CLOSE_TAG = /^<\/([A-Za-z][A-Za-z0-9-]*)\s*>$/
const ATTR = /([a-zA-Z_:][a-zA-Z0-9:._-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g

/** Opening inline tags of one span list paired with their closing tag in the same list. */
export function htmlPairs(text: string, spans: InlineSpan[]): Map<InlineSpan, { close: InlineSpan; tag: string; attrs: Record<string, string> }> {
  const out = new Map<InlineSpan, { close: InlineSpan; tag: string; attrs: Record<string, string> }>()
  const stack: { span: InlineSpan; tag: string; attrs: Record<string, string> }[] = []
  for (const sp of spans) {
    if (sp.kind !== 'html') continue
    const src = text.slice(sp.from, sp.to)
    const c = CLOSE_TAG.exec(src)
    if (c) {
      const tag = c[1].toLowerCase()
      const at = stack.map((e) => e.tag).lastIndexOf(tag)
      if (at < 0) continue
      const open = stack[at]
      stack.length = at
      out.set(open.span, { close: sp, tag, attrs: open.attrs })
      continue
    }
    const o = OPEN_TAG.exec(src)
    if (!o || src.endsWith('/>')) continue
    const tag = o[1].toLowerCase()
    if (!LIVE_TAGS.has(tag)) continue
    const attrs: Record<string, string> = {}
    for (const m of o[2].matchAll(ATTR)) {
      const name = m[1].toLowerCase()
      const value = m[2] ?? m[3] ?? m[4] ?? ''
      if (LIVE_ATTRS.has(name) && !(name === 'href' && /^\s*javascript:/i.test(value))) attrs[name] = value
    }
    stack.push({ span: sp, tag, attrs })
  }
  return out
}

/** ATX heading markup: leading "#… " and optional closing " ###". */
export function headingRange(s: string): { open: [number, number]; close?: [number, number] } | null {
  const m = atxOpen().exec(s)
  if (!m) return null
  const o = m[0].length
  const rest = s.slice(o)
  let closeRange: [number, number] | undefined
  if (/^#+[ \t]*$/.test(rest)) closeRange = [o, s.length]
  else {
    const c = /[ \t]+#+[ \t]*$/.exec(rest)
    if (c) closeRange = [o + c.index, s.length]
  }
  return { open: [0, m[0].length], close: closeRange }
}

/** Range of a textblock's text that is inline markdown. */
export function inlineRange(node: Node): [number, number] | null {
  if (node.type.spec.code) return null
  const s = node.textContent
  let from = 0
  let to = s.length
  if (node.type === schema.nodes.heading && !node.attrs.setext) {
    const h = headingRange(s)
    if (!h) return null
    from = h.open[1]
    to = h.close ? h.close[0] : s.length
  }
  while (from < to && /[ \t\r\n]/.test(s[from])) from++
  while (to > from && /[ \t\r\n]/.test(s[to - 1])) to--
  return [from, to]
}

/** Turns an image destination into a loadable URL (relative paths, typora-root-url). */
export type ImageResolver = (src: string) => string

export interface Layer {
  from: number
  to: number
  attrs: Record<string, string>
  /** markup or atomic source: no md-plain inside */
  raw?: boolean
}

function blockLayers(
  text: string,
  spans: InlineSpan[],
  touches: (a: number, b: number) => boolean,
  resolve: ImageResolver,
  layers: Layer[],
  widgets: (ImageWidget & { math?: boolean })[],
) {
  const meta = (from: number, to: number, shown: boolean, extra = '') =>
    layers.push({ from, to, raw: true, attrs: { nodeName: 'span', class: 'md-meta' + extra + (shown ? '' : ' md-hidden') } })

  const pairs = spans.some((sp) => sp.kind === 'html') ? htmlPairs(text, spans) : null
  const closers = new Map<InlineSpan, boolean>()
  for (const s of spans) {
    const shown = touches(s.from, s.to)
    switch (s.kind) {
      case 'softbreak':
      case 'hardbreak':
        continue
      case 'entity':
        // the source stays as text, hidden away from the cursor; the stylesheet shows data-entity
        layers.push({
          from: s.from, to: s.to, raw: true,
          attrs: { nodeName: 'span', class: 'md-entity' + (shown ? ' md-expand' : ''), 'md-inline': '', 'data-entity': s.text ?? '' },
        })
        meta(s.from, s.to, shown)
        continue
      case 'html': {
        const img = inlineImgTag(text.slice(s.from, s.to))
        if (img) {
          // <img>: source like a Markdown image, the picture (with its size) behind it
          const url = resolve(img.get('src') ?? '')
          layers.push({ from: s.from, to: s.to, attrs: { nodeName: 'span', class: 'md-image md-html-image' + (shown ? ' md-expand' : '') + imageStateClass(url), 'md-inline': '' } })
          layers.push({ from: s.from, to: s.to, raw: true, attrs: { nodeName: 'span', class: 'md-meta md-html-inline' + (shown ? '' : ' md-hidden') } })
          widgets.push({ at: s.to, src: url, alt: img.get('alt') ?? '', title: img.get('title') ?? '', shown, attrs: img })
          continue
        }
        const pair = pairs?.get(s)
        if (pair) {
          // span.md-html-inline > meta(open tag) + element + meta(close tag), tags hidden away from the cursor
          const live = touches(s.from, pair.close.to)
          closers.set(pair.close, live)
          layers.push({
            from: s.from, to: pair.close.to,
            attrs: { nodeName: 'span', class: 'md-html-inline' + (live ? ' md-expand' : ''), 'md-inline': '', spellcheck: 'false' },
          })
          meta(s.from, s.to, live, ' md-before md-raw-inline')
          // with the cursor inside only the source (as the theme contract says), so the caret moves
          // through it as text (an inline-block kbd would catch Home/End)
          if (pair.close.from > s.to && !live) layers.push({ from: s.to, to: pair.close.from, attrs: { nodeName: pair.tag, ...pair.attrs } })
          continue
        }
        if (closers.has(s)) {
          meta(s.from, s.to, closers.get(s)!, ' md-after md-raw-inline')
          continue
        }
        layers.push({
          from: s.from, to: s.to, raw: true,
          attrs: { nodeName: 'span', class: text.startsWith('<!--', s.from) ? 'md-comment' : 'md-html-inline', 'md-inline': '' },
        })
        continue
      }
      case 'escape':
        if (s.text && s.text.length < s.to - s.from) meta(s.from, s.from + 1, shown)
        continue
      case 'math':
        // source in span.md-inline-math (markup as md-meta), the picture as widget behind it
        layers.push({ from: s.from, to: s.to, attrs: { nodeName: 'span', class: 'md-inline-math math-jax-postprocess' + (shown ? ' md-expand' : ''), 'md-inline': '' } })
        meta(s.open[0], s.open[1], shown, ' md-before')
        if (s.close[0] > s.open[1])
          layers.push({ from: s.open[1], to: s.close[0], raw: true, attrs: { nodeName: 'span', class: 'md-math-tex md-inline-math-container' + (shown ? '' : ' md-hidden') } })
        meta(s.close[0], s.close[1], shown, ' md-after')
        if (!shown) widgets.push({ at: s.to, src: s.text ?? '', alt: '', title: '', shown, math: true })
        continue
      case 'emoji':
        // span.md-emoji > span.md-emoji-span[data-emoji] > span.md-meta: the short code stays as text,
        // hidden away from the cursor; the stylesheet shows data-emoji in its place (emoji.css)
        layers.push({
          from: s.from, to: s.to, raw: true,
          attrs: { nodeName: 'span', class: 'md-emoji' + (shown ? ' md-expand' : ''), 'md-inline': '', 'data-content': text.slice(s.open[1], s.close[0]) },
        })
        layers.push({ from: s.from, to: s.to, raw: true, attrs: { nodeName: 'span', class: 'md-emoji-span', 'data-emoji': s.text ?? '' } })
        meta(s.from, s.to, shown)
        continue
    }
    let pairClass = WRAPPER[s.kind] + (shown ? ' md-expand' : '')
    if (s.kind === 'image') {
      const url = resolve(s.href ?? '')
      pairClass += imageStateClass(url)
      widgets.push({ at: s.to, src: url, alt: text.slice(s.open[1], s.close[0]), title: s.title ?? '', shown })
    }
    const wrap: Record<string, string> = { nodeName: 'span', class: pairClass, 'md-inline': '' }
    if (s.kind === 'code' || s.kind === 'autolink' || s.kind === 'url') wrap.spellcheck = 'false'
    layers.push({ from: s.from, to: s.to, attrs: wrap })
    if (s.open[1] > s.open[0]) meta(s.open[0], s.open[1], shown, s.kind === 'link' ? ' md-before md-meta-i' : ' md-before')
    if ((s.close[1] > s.close[0] || s.kind === 'url') && s.close[0] > s.open[1]) {
      const tag = TAG[s.kind]
      const attrs: Record<string, string> = { nodeName: tag ?? 'span' }
      if (s.href !== undefined && tag === 'a' && !(s.kind === 'url' && shown)) attrs.href = s.href
      if (s.kind === 'autolink' || s.kind === 'url') attrs.class = 'md-url'
      if (s.title) attrs.title = s.title
      // collapsed image: only the picture shows, not its alt text
      if (s.kind === 'image') attrs.class = 'md-image-alt' + (shown ? '' : ' md-hidden')
      layers.push({ from: s.open[1], to: s.close[0], attrs })
    }
    if (s.close[1] > s.close[0]) meta(s.close[0], s.close[1], shown, ' md-after')
    blockLayers(text, s.children, touches, resolve, layers, widgets)
  }
}

/** One decoration per segment and covering layer, innermost first. `cursor`: offset in the block or -1. */
function segmentDecos(start: number, length: number, layers: Layer[], out: Decoration[], cursor = -1) {
  let expanded = false
  const cuts = new Set([0, length])
  for (const l of layers) cuts.add(l.from).add(l.to)
  const points = [...cuts].sort((a, b) => a - b)
  const order = layers.map((l, i) => ({ l, i }))
  order.sort((a, b) => a.l.from - b.l.from || b.l.to - a.l.to || a.i - b.i) // outermost first
  for (let k = 0; k + 1 < points.length; k++) {
    const a = points[k]
    const b = points[k + 1]
    if (a >= b) continue
    const cover = order.filter(({ l }) => l.from <= a && l.to >= b).map(({ l }) => l)
    if (!cover.some((l) => l.raw)) {
      // the plain run with the cursor is the expanded inline part when no element around it is
      const here = !expanded && cursor >= a && cursor <= b && !cover.some((l) => l.attrs.class?.includes('md-expand'))
      if (here) expanded = true
      out.push(Decoration.inline(start + a, start + b, { nodeName: 'span', class: here ? 'md-plain md-expand' : 'md-plain', 'md-inline': '' }))
    }
    for (let j = cover.length - 1; j >= 0; j--) out.push(Decoration.inline(start + a, start + b, cover[j].attrs))
  }
}

/** Views waiting for inline formulas: one finished rendering refreshes their decorations. */
const mathViews = new Set<EditorView>()
function mathDone() {
  for (const v of mathViews) {
    if (v.isDestroyed) mathViews.delete(v)
    else v.dispatch(v.state.tr.setMeta(revealKey, 'math'))
  }
}

function mathWidget(tex: string, r: ReturnType<typeof inlineMath>) {
  return (view: EditorView) => {
    mathViews.add(view)
    const span = document.createElement('span')
    span.className = 'md-inline-math-render'
    span.contentEditable = 'false'
    if (r && 'html' in r) span.innerHTML = r.html
    else {
      span.classList.add(r ? 'md-math-error' : 'md-math-wait')
      span.textContent = tex
      if (r) span.title = r.error
    }
    return span
  }
}

/** Anchor of a heading from its visible text: lower case, punctuation dropped, spaces as `-`. */
export function headingSlug(visible: string) {
  return visible
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .replace(/\s+/g, '-')
}

/** Task marker at the start of a list item's first paragraph: `[ ]`, `[x]` or `[X]` plus the blanks after it. */
export function taskMarker(text: string): { checked: boolean; end: number } | null {
  const m = /^\[([ xX])\](?:[ \t]+|$)/.exec(text)
  return m ? { checked: m[1] !== ' ', end: m[0].length } : null
}

/** The paragraph is the first child of a list item, so a task marker counts. */
export const taskHost = (parent: Node | null, index: number) => index === 0 && parent?.type === schema.nodes.list_item

function checkbox(checked: boolean) {
  return (view: EditorView, getPos: () => number | undefined) => {
    const input = document.createElement('input')
    input.type = 'checkbox'
    if (checked) input.setAttribute('checked', '')
    input.checked = checked
    input.addEventListener('mousedown', (e) => e.preventDefault())
    input.addEventListener('click', (e) => {
      e.preventDefault()
      const at = getPos()
      if (at === undefined) return
      // at = start of the item's content; +1 enters the paragraph, +1 more is the character in the brackets
      view.dispatch(view.state.tr.insertText(checked ? ' ' : 'x', at + 2, at + 3))
    })
    return input
  }
}

export function buildDecorations(state: EditorState, refs: Refs | undefined, resolve: ImageResolver = (s) => s): DecorationSet {
  const { from: selFrom, to: selTo, $from } = state.selection
  const decos: Decoration[] = []
  const notes = footnoteInfo(state.doc, (text) => footnoteRefs(text, parseInline(text, 0, text.length, refs), [0, text.length]))
  // only the nearest container of the block with the cursor (list item, table row, quote)
  if ($from.depth >= 2) {
    const pos = $from.before($from.depth - 1)
    decos.push(Decoration.node(pos, pos + $from.node($from.depth - 1).nodeSize, { class: 'md-focus-container' }))
  }
  state.doc.descendants((node, pos, parent, index) => {
    if (node.type === schema.nodes.list_item) {
      const first = node.firstChild
      const task = first?.type === schema.nodes.paragraph ? taskMarker(first.textContent) : null
      if (task) {
        const cls = 'task-list-item md-task-list-item ' + (task.checked ? 'task-list-done' : 'task-list-not-done')
        decos.push(Decoration.node(pos, pos + node.nodeSize, { class: cls }))
        decos.push(Decoration.widget(pos + 1, checkbox(task.checked), { side: -1, key: 'task:' + task.checked, ignoreSelection: true }))
      }
      return true
    }
    if (!node.isTextblock) return true
    const start = pos + 1
    const end = start + node.content.size
    if (selFrom >= start && selFrom <= end) {
      // table cells: the cell view moves the class to its span.td-span
      const cell = node.type === schema.nodes.table_cell || node.type === schema.nodes.table_header
      decos.push(Decoration.node(pos, pos + node.nodeSize, cell ? {} : { class: 'md-focus' }, { focus: true }))
    }
    if (node.type.spec.code || !node.content.size) return false
    let range = inlineRange(node)
    const text = node.textContent
    // showSourceOnFocus: the paragraph or heading with the cursor shows all of its source
    const whole = prefs.editor.showSourceOnFocus && selFrom <= end && selTo >= start &&
      (node.type === schema.nodes.paragraph || node.type === schema.nodes.heading)
    const touches = (a: number, b: number) => whole || (selFrom <= start + b && selTo >= start + a)
    const layers: Layer[] = []
    const widgets: Parameters<typeof blockLayers>[5] = []
    if (node.type === schema.nodes.heading && !node.attrs.setext) {
      const h = headingRange(text)
      const shown = touches(0, text.length)
      const cls = 'md-meta md-header-span' + (shown ? '' : ' md-hidden')
      if (h) {
        layers.push({ from: h.open[0], to: h.open[1], raw: true, attrs: { nodeName: 'span', class: cls } })
        if (h.close) layers.push({ from: h.close[0], to: h.close[1], raw: true, attrs: { nodeName: 'span', class: cls } })
      }
    }
    if (node.type === schema.nodes.footnote_def) {
      range = defLayers(text, layers)
      const label = FOOTNOTE_DEF.exec(text)?.[1]
      if (label) decos.push(reverseArea(pos, end, label, notes))
    } else if (node.type === schema.nodes.ref_def) {
      linkDefLayers(text, layers)
      range = null
    } else if (index === 0 && parent && alertType(parent)) {
      const at = alertTitle(text, start, touches(0, text.indexOf(']') + 1), layers, decos)
      if (at !== null && range) range = [Math.max(range[0], at), Math.max(range[1], at)]
    }
    const task = taskHost(parent, index) ? taskMarker(text) : null
    if (task) {
      // the checkbox stands for the marker, which is never shown; it keeps a place in the line
      // (no display:none), so the caret right after it stays where typed text belongs
      layers.push({ from: 0, to: task.end, raw: true, attrs: { nodeName: 'span', class: 'md-meta md-task-marker' } })
      if (range) range = [Math.max(range[0], task.end), Math.max(range[1], task.end)]
    }
    if (range) {
      const spans = parseInline(text, range[0], range[1], refs)
      if (imageOnlyParagraph(node, text, spans)) decos.push(imageOnlyDeco(pos, node))
      blockLayers(text, spans, touches, resolve, layers, widgets)
      if (text.includes('[^')) for (const r of footnoteRefs(text, spans, range)) refDecos(r, touches(r.from, r.to), notes, start, layers, decos)
    }
    const cursor = selFrom === selTo && selFrom >= start && selFrom <= end ? selFrom - start : -1
    segmentDecos(start, text.length, layers, decos, cursor)
    for (const w of widgets) {
      if (w.math) {
        const r = inlineMath(w.src, () => mathDone())
        const state = r ? ('html' in r ? 'ok' : 'err') : 'wait'
        decos.push(Decoration.widget(start + w.at, mathWidget(w.src, r), { side: 1, key: `mjx:${state}:${w.src}`, ignoreSelection: true }))
        continue
      }
      decos.push(imageWidgetDeco(start + w.at, w))
    }
    return false
  })
  return DecorationSet.create(state.doc, decos)
}

export const revealKey = new PluginKey('reveal')
setImageRefresh((v) => v.dispatch(v.state.tr.setMeta(revealKey, 'image')))

export function revealPlugin(getRefs: (state: EditorState) => Refs | undefined, getResolver?: () => ImageResolver | undefined) {
  return new Plugin({
    key: revealKey,
    props: { decorations: (state) => buildDecorations(state, getRefs(state), getResolver?.()) },
  })
}
