// Renders formulas and diagrams for an export (asked by the main process, see
// src/main/export/prerender.ts). Diagrams take the export theme's variables (`req.vars`);
// without any (third-party themes, plain HTML) the libraries' default look.
import { texToSvg } from '../editor/render/mathjax'
import { renderDiagram } from '../editor/render/diagrams'
import { diagramOptions } from '../editor/render/diagram-theme'
import type { RenderRequest, RenderResponse } from '../main/export/prerender'

declare global {
  interface Window {
    blattwerkExportRender?: (req: RenderRequest) => Promise<RenderResponse>
  }
}

window.blattwerkExportRender = async (req) => {
  const math = await texToSvg(req.math)
  const opts = diagramOptions(req.vars ?? {})
  const diagrams: RenderResponse['diagrams'] = []
  for (const d of req.diagrams) {
    try {
      diagrams.push({ svg: (await renderDiagram(d.lang, d.code, opts)).svg })
    } catch (e) {
      diagrams.push({ error: (e as Error).message })
    }
  }
  return { math, diagrams }
}
