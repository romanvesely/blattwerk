// Images in the editor: the preview widget behind the source (`span.md-image.md-image-preview`),
// load state (`md-img-loaded` / `md-img-error`), `<img>` written as inline HTML with width, height
// and `style="zoom:…"`, the paragraph that holds nothing but one image (centred), reloading all
// images, and finding the image under a position.

import { Decoration, type EditorView } from 'prosemirror-view'
import type { Node } from 'prosemirror-model'
import { parseInline, type InlineSpan, type Refs } from '../inline'
import { schema } from '../schema'
import { htmlImgAttrs, imageParts, styleZoom, type ImageParts } from './image-syntax'

/** Load state of image URLs, shared by all editors. */
export const imageState = new Map<string, 'ok' | 'error'>()
/** Bumped by reloadImages(): new widgets, URLs fetched anew. */
let generation = 0
const views = new Set<EditorView>()
let refresh: (view: EditorView) => void = () => {}

export const imageGeneration = () => generation

/** Called by the reveal plugin once: how to redraw a view's decorations. */
export function setImageRefresh(fn: (view: EditorView) => void) {
  refresh = fn
}

/** Forget load states and fetch every picture again. */
export function reloadImages() {
  generation++
  imageState.clear()
  for (const v of views) {
    if (v.isDestroyed) views.delete(v)
    else refresh(v)
  }
}

const withGeneration = (src: string) => (generation && /^file:/i.test(src) ? src + (src.includes('?') ? '&' : '?') + 'r=' + generation : src)

export interface ImageWidget {
  at: number
  src: string
  alt: string
  title: string
  shown: boolean
  /** size from `<img width height style>` */
  attrs?: Map<string, string>
}

export function imageWidget(w: ImageWidget) {
  return (view: EditorView) => {
    views.add(view)
    const wrap = document.createElement('span')
    const state = imageState.get(w.src)
    wrap.className = 'md-image md-image-preview' + (w.shown ? ' md-expand' : '') + (state === 'ok' ? ' md-img-loaded' : '')
    wrap.contentEditable = 'false'
    wrap.dataset.src = w.src
    const img = document.createElement('img')
    img.alt = w.alt
    img.referrerPolicy = 'no-referrer'
    if (w.title) img.title = w.title
    const width = w.attrs?.get('width')
    const height = w.attrs?.get('height')
    if (width && /^\d+(\.\d+)?(px|%)?$/.test(width)) img.style.width = /\d$/.test(width) ? width + 'px' : width
    if (height && /^\d+(\.\d+)?(px|%)?$/.test(height)) img.style.height = /\d$/.test(height) ? height + 'px' : height
    const zoom = styleZoom(w.attrs?.get('style'))
    if (zoom) img.style.setProperty('zoom', String(zoom))
    const mark = (s: 'ok' | 'error') => {
      if (imageState.get(w.src) === s) return
      imageState.set(w.src, s)
      if (!view.isDestroyed) refresh(view)
    }
    img.addEventListener('load', () => mark('ok'))
    img.addEventListener('error', () => mark('error'))
    img.src = withGeneration(w.src)
    if (state === 'error') wrap.classList.add('md-img-error')
    wrap.appendChild(img)
    return wrap
  }
}

export const imageWidgetDeco = (pos: number, w: ImageWidget) =>
  Decoration.widget(pos, imageWidget(w), {
    side: 1,
    key: `img:${generation}:${w.shown ? 1 : 0}:${imageState.get(w.src) ?? ''}:${w.src}:${w.attrs ? [...w.attrs].join() : ''}`,
    ignoreSelection: true,
  })

/** Load-state class for the span around an image's source. */
export function imageStateClass(url: string): string {
  const s = imageState.get(url)
  return s === 'error' ? ' md-img-error' : s === 'ok' ? ' md-img-loaded' : ''
}

/** `<img …>` written inline: the attributes, or null for other HTML. */
export const inlineImgTag = (html: string) => (/^<img[\s/>]/i.test(html) ? htmlImgAttrs(html) : null)

/** A paragraph that holds one image and nothing else (blanks aside) is centred. */
export function imageOnlyParagraph(node: Node, text: string, spans: InlineSpan[]): boolean {
  if (node.type !== schema.nodes.paragraph) return false
  const real = spans.filter((s) => s.kind !== 'softbreak')
  if (real.length !== 1) return false
  const s = real[0]
  const isImg = s.kind === 'image' || (s.kind === 'html' && !!inlineImgTag(text.slice(s.from, s.to)))
  return isImg && !text.slice(0, s.from).trim() && !text.slice(s.to).trim()
}

export const imageOnlyDeco = (pos: number, node: Node) => Decoration.node(pos, pos + node.nodeSize, { class: 'md-image-only' })

export interface FoundImage {
  /** document positions of the image source */
  from: number
  to: number
  text: string
  parts: ImageParts | null
  /** reference image: the destination lives in a definition */
  ref: boolean
}

function imagesIn(text: string, refs?: Refs): InlineSpan[] {
  const out: InlineSpan[] = []
  const walk = (spans: InlineSpan[]) => {
    for (const s of spans) {
      if (s.kind === 'image' || (s.kind === 'html' && inlineImgTag(text.slice(s.from, s.to)))) out.push(s)
      walk(s.children ?? [])
    }
  }
  walk(parseInline(text, 0, text.length, refs))
  return out
}

/** All images of the document, in order. */
export function allImages(doc: Node, refs?: Refs): FoundImage[] {
  const out: FoundImage[] = []
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true
    if (node.type.spec.code) return false
    const text = node.textContent
    if (!text.includes('![') && !/<img/i.test(text)) return false
    for (const s of imagesIn(text, refs)) {
      const t = text.slice(s.from, s.to)
      out.push({ from: pos + 1 + s.from, to: pos + 1 + s.to, text: t, parts: imageParts(t), ref: s.kind === 'image' && !imageParts(t) })
    }
    return false
  })
  return out
}

/** The image whose source covers or ends at `pos` (a preview widget sits right behind it). */
export function imageAt(doc: Node, pos: number, refs?: Refs): FoundImage | null {
  const hits = allImages(doc, refs).filter((i) => pos >= i.from && pos <= i.to)
  return hits.sort((a, b) => a.to - a.from - (b.to - b.from))[0] ?? null
}
