// Diagram fences to SVG: mermaid, sequence (js-sequence-diagrams) and flow (flowchart.js).
// The libraries load on first use, so tests without a browser never touch them.
// All three draw into an off-screen element (`#mermaid-canvas`), because they measure text.

import { t } from '../../i18n'

export interface DiagramOptions {
  /** mermaid theme name (default, dark, forest, neutral, base) */
  theme?: string
  /** mermaid themeVariables (colours; best with theme `base`) */
  themeVariables?: Record<string, unknown>
  /** sequence diagram style: simple or hand */
  sequenceTheme?: string
  /** sequence diagram font and colours (font-family, font-size, line-color, element-color, fill, font-color) */
  sequence?: Record<string, string | number>
  /** flowchart.js options (colours, fonts, `symbols`) */
  flow?: Record<string, unknown>
}

export interface DiagramResult {
  svg: string
  /** mermaid diagram type (flowchart, sequence, pie …) */
  mermaidType?: string
}

let counter = 0

/** Off-screen host for measuring; laid out (not display:none) so getBBox works. */
function canvas(): HTMLElement {
  let el = document.getElementById('mermaid-canvas')
  if (!el) {
    el = document.createElement('div')
    el.id = 'mermaid-canvas'
    el.setAttribute('aria-hidden', 'true')
    el.style.cssText = 'position:fixed;left:-10000px;top:0;width:2000px;visibility:hidden;pointer-events:none'
    document.body.appendChild(el)
  }
  return el
}

type Mermaid = typeof import('mermaid').default
let mermaidLib: Promise<Mermaid> | null = null
/** theme and variables of the last initialize */
let mermaidConfig: string | null = null
/** mermaid's configuration is global: renders run one after the other */
let queue: Promise<unknown> = Promise.resolve()

async function mermaid(code: string, theme: string, themeVariables?: Record<string, unknown>): Promise<DiagramResult> {
  mermaidLib ??= import('mermaid').then((m) => m.default)
  const lib = await mermaidLib
  const config = JSON.stringify([theme, themeVariables ?? null])
  if (mermaidConfig !== config) {
    // labels as SVG text, not HTML in foreignObject: PNG export through a canvas stays possible
    lib.initialize({
      startOnLoad: false,
      theme: theme as 'default',
      ...(themeVariables ? { themeVariables } : {}),
      securityLevel: 'strict',
      htmlLabels: false,
      flowchart: { htmlLabels: false },
    })
    mermaidConfig = config
  }
  const id = `mermaidChart${counter++}`
  try {
    const { svg, diagramType } = await lib.render(id, code, canvas())
    return { svg, mermaidType: diagramType }
  } catch (e) {
    throw new Error(message(e))
  } finally {
    // mermaid leaves its temporary node (and on errors an error picture) behind
    document.getElementById('d' + id)?.remove()
    document.getElementById(id)?.remove()
  }
}

interface SequenceDiagram {
  parse(code: string): { drawSVG(el: HTMLElement, opts: { theme: string }): void }
}
let sequenceLib: Promise<SequenceDiagram> | null = null

async function sequence(code: string, theme: string, style: Record<string, string | number> = {}): Promise<DiagramResult> {
  sequenceLib ??= (async () => {
    // the distributed file expects Raphael and underscore as globals
    const g = globalThis as unknown as Record<string, unknown>
    g.Raphael ??= (await import('raphael')).default
    g._ ??= (await import('underscore')).default
    const mod = (await import('@rokt33r/js-sequence-diagrams/dist/sequence-diagram-raphael.js')) as unknown as {
      default?: SequenceDiagram
    }
    return (mod.default ?? (g.Diagram as SequenceDiagram)) as SequenceDiagram
  })()
  const Diagram = await sequenceLib
  // the font goes in before drawing (boxes are measured with it), colours are swapped afterwards
  const font: Record<string, string | number> = {}
  for (const k of ['font-family', 'font-size']) if (style[k] !== undefined) font[k] = style[k]
  return draw(
    (el) => Diagram.parse(code).drawSVG(el, { ...font, theme: theme === 'hand' ? 'hand' : 'simple' }),
    (svg) => recolorSequence(svg, style),
  )
}

/**
 * The sequence library draws with fixed colours: black lines, arrows and text, boxes white
 * with a black border. Each is replaced by the theme's colour where one is set.
 */
function recolorSequence(svg: SVGSVGElement, style: Record<string, string | number>) {
  const get = (k: string) => (style[k] === undefined ? undefined : String(style[k]))
  const line = get('line-color')
  const border = get('element-color')
  const fill = get('fill')
  const text = get('font-color')
  const black = (v: string | null) => v === '#000000' || v === '#000' || v === 'black'
  const white = (v: string | null) => v === '#ffffff' || v === '#fff' || v === 'white'
  for (const el of svg.querySelectorAll('*')) {
    const tag = el.tagName.toLowerCase()
    const isText = tag === 'text' || tag === 'tspan'
    const box = white(el.getAttribute('fill'))
    if (box) {
      if (fill) el.setAttribute('fill', fill)
      if (border && black(el.getAttribute('stroke'))) el.setAttribute('stroke', border)
      continue
    }
    if (black(el.getAttribute('stroke')) && line) el.setAttribute('stroke', line)
    if (black(el.getAttribute('fill'))) {
      const c = isText ? text : line
      if (c) el.setAttribute('fill', c)
    }
  }
}

interface FlowChart {
  parse(code: string): { drawSVG(el: HTMLElement, opts?: object): void }
}
let flowLib: Promise<FlowChart> | null = null

async function flow(code: string, options?: Record<string, unknown>): Promise<DiagramResult> {
  flowLib ??= import('flowchart.js').then((m) => (m.default ?? m) as unknown as FlowChart)
  const lib = await flowLib
  return draw((el) => lib.parse(code).drawSVG(el, options))
}

function draw(fn: (el: HTMLElement) => void, after?: (svg: SVGSVGElement) => void): DiagramResult {
  const el = document.createElement('div')
  canvas().appendChild(el)
  try {
    try {
      fn(el)
    } catch (e) {
      throw new Error(message(e))
    }
    const svg = el.querySelector('svg')
    if (!svg) throw new Error(t('renderer.diagram.noOutput'))
    after?.(svg)
    return { svg: svg.outerHTML }
  } finally {
    el.remove()
  }
}

function message(e: unknown): string {
  if (e instanceof Error) return e.message
  if (e && typeof e === 'object' && 'message' in e) return String((e as { message: unknown }).message)
  return String(e)
}

export const DIAGRAM_LANGS = ['mermaid', 'sequence', 'flow']

/** Renders one diagram fence; throws an Error with a readable message on a syntax error. */
export function renderDiagram(lang: string, code: string, opts: DiagramOptions = {}): Promise<DiagramResult> {
  const job = async (): Promise<DiagramResult> => {
    switch (lang) {
      case 'mermaid':
        return mermaid(code, opts.theme || 'default', opts.themeVariables)
      case 'sequence':
        return sequence(code, opts.sequenceTheme || 'simple', opts.sequence)
      case 'flow':
        return flow(code, opts.flow)
    }
    throw new Error(t('renderer.diagram.unknownLang', { lang }))
  }
  const run = queue.then(job, job)
  queue = run.catch(() => undefined)
  return run
}
