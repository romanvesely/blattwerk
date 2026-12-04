// Footnotes: references `[^name]` in the text and definitions `[^name]: …` in place.
// A definition is a textblock holding its source lines (continuation lines included);
// decorations split it into name, separator and content.
// Link reference definitions (`[name]: url`) get the same treatment.

import type { Node, NodeSpec, NodeType } from 'prosemirror-model'
import { Plugin, TextSelection, type EditorState, type Transaction } from 'prosemirror-state'
import { Decoration, type EditorView } from 'prosemirror-view'
import { cid } from '../schema'
import { walkSpans, type InlineSpan, type Refs } from '../inline'
import { md } from '../md'
import { FOOTNOTE_DEF } from './rules'
import { t } from '../../i18n'

export { FOOTNOTE_DEF }
import type { Layer } from '../decorations'

export function footnoteDefSpec(): NodeSpec {
  return {
    group: 'block',
    content: 'text*',
    marks: '',
    whitespace: 'pre',
    attrs: { sid: { default: null } },
    toDOM: () => ['div', { cid: cid(), mdtype: 'def_footnote', class: 'footnotes md-def-footnote md-end-block' }, 0],
  }
}

// --- what the document defines and references ------------------------------------------------

export interface FootnoteInfo {
  /** label -> content of the definition (plain source, for the hover) */
  defs: Map<string, string>
  /** label -> positions (absolute) of the references, in document order */
  refs: Map<string, number[]>
}

const REF = /\[\^([^\]\s]+)\]/g
const norm = (label: string) => label.toLowerCase()

/** Footnote references in a text block: matches not inside code, links, HTML, escapes; pairs fully around or apart. */
export function footnoteRefs(text: string, spans: InlineSpan[], range: [number, number]): { from: number; to: number; label: string }[] {
  const blockers: [number, number][] = []
  walkSpans(spans, (s) => {
    if (s.kind === 'strong' || s.kind === 'em' || s.kind === 'strike') {
      blockers.push([s.open[0], s.open[1]], [s.close[0], s.close[1]])
    } else if (s.kind !== 'softbreak' && s.kind !== 'hardbreak') blockers.push([s.from, s.to])
  })
  const out: { from: number; to: number; label: string }[] = []
  REF.lastIndex = range[0]
  for (let m = REF.exec(text); m && m.index < range[1]; m = REF.exec(text)) {
    const from = m.index
    const to = from + m[0].length
    if (to > range[1]) break
    if (text[to] === '(' || text[to] === ':') continue
    if (blockers.some(([a, b]) => a < to && b > from)) continue
    out.push({ from, to, label: m[1] })
  }
  return out
}

const infoCache = new WeakMap<Node, FootnoteInfo>()

export function footnoteInfo(doc: Node, scan: (text: string) => { from: number; label: string }[]): FootnoteInfo {
  const cached = infoCache.get(doc)
  if (cached) return cached
  const info: FootnoteInfo = { defs: new Map(), refs: new Map() }
  doc.descendants((n, pos) => {
    if (!n.isTextblock) return true
    const text = n.textContent
    if (n.type.name === 'footnote_def') {
      const m = FOOTNOTE_DEF.exec(text)
      if (m && !info.defs.has(norm(m[1]))) info.defs.set(norm(m[1]), defContent(text, m[0].length))
    } else if (!n.type.spec.code && text.includes('[^')) {
      for (const r of scan(text)) {
        const list = info.refs.get(norm(r.label)) ?? []
        list.push(pos + 1 + r.from)
        info.refs.set(norm(r.label), list)
      }
    }
    return false
  })
  infoCache.set(doc, info)
  return info
}

function defContent(text: string, start: number): string {
  return text
    .slice(start)
    .split('\n')
    .map((l) => l.trim())
    .join('\n')
    .trim()
}

/**
 * One footnote reference. Collapsed: the source is hidden and a single widget
 * `sup.md-footnote > span.md-meta, span.md-text, span.md-meta` stands for it (themes give
 * the sup a box, which must not repeat per text piece). With the cursor on it: the source
 * as `sup.md-footnote` pieces with visible markup.
 */
export function refDecos(
  r: { from: number; to: number; label: string }, shown: boolean, info: FootnoteInfo, start: number, layers: Layer[], decos: Decoration[],
) {
  const def = info.defs.get(norm(r.label))
  const wrap: Record<string, string> = { nodeName: 'sup', class: 'md-footnote' + (shown ? ' md-expand' : ''), 'md-inline': '', 'data-ref': r.label }
  if (def !== undefined) wrap.title = def
  else {
    wrap.class += ' md-footnote-missing'
    wrap.title = t('renderer.footnote.missing', { label: r.label })
  }
  if (!shown) {
    layers.push({ from: r.from, to: r.to, raw: true, attrs: { nodeName: 'span', class: 'md-meta md-hidden' } })
    decos.push(
      Decoration.widget(start + r.to, () => {
        const sup = document.createElement('sup')
        for (const [k, v] of Object.entries(wrap)) if (k !== 'nodeName') sup.setAttribute(k, v)
        sup.setAttribute('contenteditable', 'false')
        const part = (cls: string, text: string) => {
          const s = document.createElement('span')
          s.className = cls
          s.textContent = text
          return s
        }
        sup.append(part('md-meta md-before md-hidden', '[^'), part('md-text', r.label), part('md-meta md-after md-hidden', ']'))
        sup.querySelector('.md-text')!.setAttribute('spellcheck', 'false')
        return sup
      }, { side: -1, key: `fn:${r.label}:${wrap.title}`, ignoreSelection: true }),
    )
    return
  }
  layers.push(
    { from: r.from, to: r.to, attrs: wrap },
    { from: r.from, to: r.from + 2, raw: true, attrs: { nodeName: 'span', class: 'md-meta md-before' } },
    { from: r.from + 2, to: r.to - 1, attrs: { nodeName: 'span', class: 'md-text', spellcheck: 'false' } },
    { from: r.to - 1, to: r.to, raw: true, attrs: { nodeName: 'span', class: 'md-meta md-after' } },
  )
}

/** Layers of a footnote definition; returns the range of its content for inline parsing. */
export function defLayers(text: string, layers: Layer[]): [number, number] | null {
  const m = FOOTNOTE_DEF.exec(text)
  if (!m) return null
  const open = m[0].indexOf('[')
  const nameEnd = m[0].length - 2 // the `]` before `:`
  let split = m[0].length
  while (split < text.length && (text[split] === ' ' || text[split] === '\t')) split++
  layers.push(
    { from: open, to: nameEnd + 1, attrs: { nodeName: 'span', class: 'md-def-name' } },
    { from: open, to: open + 2, raw: true, attrs: { nodeName: 'span', class: 'md-meta md-before' } },
    { from: nameEnd, to: nameEnd + 1, raw: true, attrs: { nodeName: 'span', class: 'md-meta md-after' } },
    { from: nameEnd + 1, to: split, raw: true, attrs: { nodeName: 'span', class: 'md-def-split md-def-f md-meta' } },
  )
  if (split < text.length) layers.push({ from: split, to: text.length, attrs: { nodeName: 'span', class: 'md-def-content' } })
  return [split, text.length]
}

/** `span.md-reverse-footnote-area` at the end of a definition: one back link per reference. */
export function reverseArea(pos: number, end: number, label: string, info: FootnoteInfo): Decoration {
  const count = info.refs.get(norm(label))?.length ?? 0
  return Decoration.widget(
    end,
    (view: EditorView) => {
      const area = document.createElement('span')
      area.className = 'md-reverse-footnote-area'
      area.setAttribute('contenteditable', 'false')
      for (let i = 0; i < count; i++) {
        const a = document.createElement('a')
        a.className = 'reversefootnote'
        a.dataset.index = String(i)
        a.title = t('renderer.footnote.back')
        a.textContent = '↩'
        a.addEventListener('mousedown', (e) => {
          e.preventDefault()
          jumpToRef(view, label, i)
        })
        area.appendChild(a)
      }
      return area
    },
    { side: 1, key: `fnrev:${pos}:${label}:${count}`, ignoreSelection: true },
  )
}

function jumpToRef(view: EditorView, label: string, index: number) {
  const info = infoCache.get(view.state.doc)
  const at = info?.refs.get(norm(label))?.[index]
  if (at === undefined) return
  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, at + 2)).scrollIntoView())
  view.focus()
}

/** Click on a reference (outside editing) jumps to its definition. */
export function jumpToDef(state: EditorState, label: string): number | null {
  let found: number | null = null
  state.doc.descendants((n, pos) => {
    if (found !== null) return false
    if (n.type.name === 'footnote_def') {
      const m = FOOTNOTE_DEF.exec(n.textContent)
      if (m && norm(m[1]) === norm(label)) found = pos + 1 + n.textContent.length
      return false
    }
    return !n.isTextblock
  })
  return found
}

// --- link reference definitions ----------------------------------------------------------------

const LINK_DEF = /^( {0,3})(\[)((?:[^\]\\]|\\.)+)(\])(:)([ \t]*)(<[^>\n]*>|[^ \t\n]+)?/

/** Layers of a block of link reference definitions, line by line. */
export function linkDefLayers(text: string, layers: Layer[]) {
  let at = 0
  for (const line of text.split('\n')) {
    const m = LINK_DEF.exec(line)
    if (m) {
      const open = at + m[1].length
      const close = open + 1 + m[3].length
      layers.push(
        { from: open, to: close + 1, attrs: { nodeName: 'span', class: 'md-def-name' } },
        { from: open, to: open + 1, raw: true, attrs: { nodeName: 'span', class: 'md-meta md-before' } },
        { from: close, to: close + 1, raw: true, attrs: { nodeName: 'span', class: 'md-meta md-after' } },
        { from: close + 1, to: close + 2 + m[6].length, raw: true, attrs: { nodeName: 'span', class: 'md-def-split md-meta' } },
      )
      if (m[7]) {
        const u = close + 2 + m[6].length
        const href = m[7].replace(/^<|>$/g, '')
        layers.push({ from: u, to: u + m[7].length, attrs: { nodeName: 'a', class: 'md-def-url', href, spellcheck: 'false' } })
        if (u + m[7].length < at + line.length) {
          layers.push({ from: u + m[7].length, to: at + line.length, attrs: { nodeName: 'span', class: 'md-def-title' } })
        }
      }
    }
    at += line.length + 1
  }
}

// --- keeping node types in line with the text ----------------------------------------------------

/** The text consists of link reference definitions only. */
export function isLinkDefs(text: string): boolean {
  if (!/^ {0,3}\[/.test(text)) return false
  const env: { references?: Refs } = {}
  return md.parse(text, env).length === 0 && !!env.references
}

const refCache = new WeakMap<Node, Refs>()

/** Link references: those read at load, overridden by the definitions now in the document. */
export function liveRefs(doc: Node, loaded: Refs | undefined): Refs | undefined {
  let refs = refCache.get(doc)
  if (!refs) {
    const found: Refs = {}
    doc.forEach((n) => {
      if (n.type.name !== 'ref_def') return
      const env: { references?: Refs } = {}
      md.parse(n.textContent, env)
      for (const k in env.references) found[k] ??= env.references[k]
    })
    refCache.set(doc, (refs = found))
  }
  return Object.keys(refs).length ? { ...loaded, ...refs } : loaded
}

/**
 * A paragraph that starts like a footnote definition becomes one (and back); a top-level
 * paragraph made of link reference definitions becomes a definition block (and back).
 */
export const defSync = new Plugin({
  appendTransaction(trs, _old, state) {
    if (!trs.some((t) => t.docChanged)) return null
    const T = state.schema.nodes
    let tr: Transaction | null = null
    const set = (pos: number, type: NodeType, sid: unknown) => (tr ??= state.tr).setNodeMarkup(pos, type, { sid })
    state.doc.descendants((n, pos, parent) => {
      if (!n.isTextblock) return true
      const text = n.textContent
      if (n.type === T.paragraph) {
        if (FOOTNOTE_DEF.test(text)) set(pos, T.footnote_def, n.attrs.sid)
        else if (parent === state.doc && isLinkDefs(text)) set(pos, T.ref_def, n.attrs.sid)
      } else if (n.type === T.footnote_def && !FOOTNOTE_DEF.test(text)) set(pos, T.paragraph, n.attrs.sid)
      else if (n.type === T.ref_def && !isLinkDefs(text)) set(pos, T.paragraph, n.attrs.sid)
      return false
    })
    return tr
  },
})
