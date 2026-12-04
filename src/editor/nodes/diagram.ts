// Live preview of diagram fences (mermaid, sequence, flow) under the code, inside the pre:
// `.md-diagram-panel-preview` holds the SVG, `.md-diagram-panel-error` the message of the
// last failed render while the last good picture stays. Right click on the picture offers
// saving as SVG/PNG and copying as picture.

import { registerPreview, type FencePanel, type FencePreview } from './advanced'
import { renderDiagram } from '../render/diagrams'
import { DIAGRAM_VAR, diagramOptions } from '../render/diagram-theme'
import { prefs } from './options'
import { t } from '../../i18n'

const DELAY = 300

const cssVar = (name: string) =>
  typeof getComputedStyle === 'function' ? getComputedStyle(document.documentElement).getPropertyValue(name).trim().replace(/^["']|["']$/g, '') : ''

/** Diagram variables (`--mermaid-*`, `--sequence-*`, `--flow-*`) of a computed style. */
export function styleVars(style: CSSStyleDeclaration): Record<string, string> {
  const out: Record<string, string> = {}
  for (let i = 0; i < style.length; i++) {
    const prop = style[i]
    if (DIAGRAM_VAR.test(prop)) out[prop] = style.getPropertyValue(prop)
  }
  return out
}

/** Diagram options from the theme on :root (see src/editor/render/diagram-theme.ts). */
export const diagramTheme = () => diagramOptions(typeof getComputedStyle === 'function' ? styleVars(getComputedStyle(document.documentElement)) : {})

const live = new Set<DiagramPreview>()
let observer: MutationObserver | null = null

/** A theme switch sets html[data-theme] once all sheets have loaded: render everything again. */
function watchTheme() {
  if (observer || typeof MutationObserver === 'undefined') return
  let last = JSON.stringify(diagramTheme())
  observer = new MutationObserver(() => {
    const now = JSON.stringify(diagramTheme())
    if (now === last) return
    last = now
    for (const p of live) p.render()
  })
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'class', 'style'] })
}

class DiagramPreview implements FencePreview {
  code = ''
  timer: ReturnType<typeof setTimeout> | null = null
  seq = 0
  first = true
  destroyed = false

  constructor(
    readonly lang: string,
    readonly p: FencePanel,
  ) {
    live.add(this)
    watchTheme()
    p.preview.addEventListener('contextmenu', (e) => {
      const svg = p.preview.querySelector('svg')
      if (!svg) return
      e.preventDefault()
      e.stopPropagation()
      showMenu(e.clientX, e.clientY, svg, lang)
    })
  }

  update(code: string) {
    if (code === this.code && !this.first) return
    this.code = code
    if (this.timer) clearTimeout(this.timer)
    // the first picture comes at once (opening a file), typing waits for a pause
    if (this.first) {
      this.first = false
      this.render()
    } else this.timer = setTimeout(() => this.render(), DELAY)
  }

  render() {
    this.timer = null
    const n = ++this.seq
    const { preview, error, pre } = this.p
    if (!this.code.trim()) {
      preview.replaceChildren()
      error.replaceChildren()
      pre.removeAttribute('mermaid-type')
      return
    }
    renderDiagram(this.lang, this.code, diagramTheme()).then(
      (r) => {
        if (this.destroyed || n !== this.seq) return
        preview.innerHTML = r.svg
        error.replaceChildren()
        if (r.mermaidType !== undefined) pre.setAttribute('mermaid-type', r.mermaidType)
      },
      (e: Error) => {
        if (this.destroyed || n !== this.seq) return
        error.textContent = e.message
      },
    )
  }

  destroy() {
    this.destroyed = true
    if (this.timer) clearTimeout(this.timer)
    live.delete(this)
  }
}

registerPreview(['mermaid', 'sequence', 'flow'], 'md-diagram md-fences-advanced', (lang, panel) => new DiagramPreview(lang, panel), () => prefs.markdown.diagrams)

// --- context menu -----------------------------------------------------------------------------

interface DiagramApi {
  save(kind: 'svg' | 'png', data: string, name: string): Promise<string | null>
  copyImage(pngDataUrl: string): Promise<void>
}
const api = (): DiagramApi | undefined => (globalThis as unknown as { blattwerk?: { diagram?: DiagramApi } }).blattwerk?.diagram

/** Standalone SVG text (namespaces present, size fixed from the shown picture). */
export function svgText(svg: SVGSVGElement): string {
  const copy = svg.cloneNode(true) as SVGSVGElement
  copy.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
  copy.setAttribute('xmlns:xlink', 'http://www.w3.org/1999/xlink')
  const box = svg.getBoundingClientRect()
  if (box.width && box.height) {
    copy.setAttribute('width', String(Math.ceil(box.width)))
    copy.setAttribute('height', String(Math.ceil(box.height)))
    copy.style.removeProperty('max-width')
  }
  return '<?xml version="1.0" encoding="UTF-8"?>\n' + new XMLSerializer().serializeToString(copy)
}

/** PNG (twice the shown size) on the theme's background colour. */
export async function svgToPng(svg: SVGSVGElement, scale = 2): Promise<string> {
  const text = svgText(svg)
  const box = svg.getBoundingClientRect()
  const img = new Image()
  img.src = 'data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(text)))
  await img.decode()
  const w = Math.max(1, Math.ceil((box.width || img.width) * scale))
  const h = Math.max(1, Math.ceil((box.height || img.height) * scale))
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const ctx = c.getContext('2d')!
  ctx.fillStyle = cssVar('--bg-color') || '#fff'
  ctx.fillRect(0, 0, w, h)
  ctx.drawImage(img, 0, 0, w, h)
  return c.toDataURL('image/png')
}

let menu: HTMLElement | null = null
function closeMenu() {
  menu?.remove()
  menu = null
}

function showMenu(x: number, y: number, svg: SVGSVGElement, lang: string) {
  closeMenu()
  const a = api()
  const el = document.createElement('ul')
  el.className = 'dropdown-menu bw-diagram-menu'
  el.setAttribute('role', 'menu')
  const item = (label: string, fn: () => Promise<unknown>) => {
    const li = document.createElement('li')
    const btn = document.createElement('a')
    btn.textContent = label
    btn.setAttribute('role', 'menuitem')
    li.appendChild(btn)
    if (!a) li.classList.add('disabled')
    li.addEventListener('mousedown', (e) => e.preventDefault())
    li.addEventListener('click', () => {
      closeMenu()
      if (a) fn().catch((err) => console.error('[diagram]', err))
    })
    el.appendChild(li)
  }
  item(t('renderer.diagram.saveSvg'), () => a!.save('svg', svgText(svg), lang))
  item(t('renderer.diagram.savePng'), async () => a!.save('png', await svgToPng(svg), lang))
  item(t('renderer.diagram.copyImage'), async () => a!.copyImage(await svgToPng(svg)))
  el.style.left = x + 'px'
  el.style.top = y + 'px'
  document.body.appendChild(el)
  menu = el
  const off = (e: Event) => {
    if (e.type === 'keydown' && (e as KeyboardEvent).key !== 'Escape') return
    if (e.type === 'mousedown' && el.contains(e.target as Node)) return
    closeMenu()
    document.removeEventListener('mousedown', off, true)
    document.removeEventListener('keydown', off, true)
    window.removeEventListener('blur', off)
  }
  document.addEventListener('mousedown', off, true)
  document.addEventListener('keydown', off, true)
  window.addEventListener('blur', off)
}
