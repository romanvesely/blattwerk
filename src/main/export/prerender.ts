// Before an export: formulas and diagrams go to the window's renderer (MathJax, mermaid and
// friends need a browser) and come back as SVG; the export then looks them up synchronously.

import { collectRenderables, preparedRenderers, type Renderables, type Renderers } from './markdown'

export type RenderRequest = Renderables & {
  /** diagram variables of the export theme (`--mermaid-*`, `--sequence-*`, `--flow-*`) */
  vars?: Record<string, string>
}

export interface RenderResponse {
  math: ({ html: string } | { error: string })[]
  diagrams: ({ svg: string } | { error: string })[]
}

/** Renderers with prepared SVG, or undefined when there is nothing to render or rendering failed. */
export async function prepareRenderers(
  source: string,
  render: (req: RenderRequest) => Promise<RenderResponse>,
  vars?: Record<string, string>,
): Promise<Renderers | undefined> {
  const items = collectRenderables(source)
  if (!items.math.length && !items.diagrams.length) return undefined
  let res: RenderResponse
  try {
    res = await render(vars && Object.keys(vars).length ? { ...items, vars } : items)
  } catch (err) {
    console.error('[export] formulas/diagrams not rendered:', err)
    return undefined
  }
  const math = items.math.map((_, i) => {
    const r = res.math?.[i]
    return r && 'html' in r ? r.html : null
  })
  const diagrams = items.diagrams.map((_, i) => {
    const r = res.diagrams?.[i]
    return r && 'svg' in r ? r.svg : null
  })
  return preparedRenderers(items, math, diagrams)
}
