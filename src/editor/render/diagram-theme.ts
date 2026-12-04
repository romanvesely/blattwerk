// Diagram looks from theme variables (CSS custom properties on :root). The editor reads them
// from the computed style, an export reads them from the export theme's CSS (main process).
//
//   --mermaid-theme            mermaid theme name (default, base, …)
//   --mermaid-var-<name>       mermaid themeVariables; a `-` in the name nests
//   --sequence-theme           js-sequence-diagrams style: simple or hand
//   --sequence-<option>        font-family, font-size, line-color, element-color (box border),
//                              fill (box), font-color
//   --flow-<option>            flowchart.js options (line-color, element-color, fill, font-color,
//                              font-family, font-size, line-width, …)
//   --flow-<symbol>-<option>   the same for one symbol kind (start, end, operation, condition, …)

import type { DiagramOptions } from './diagrams'

/** Custom properties that matter for diagrams. */
export const DIAGRAM_VAR = /^--(mermaid|sequence|flow)-/

const MERMAID_VAR = '--mermaid-var-'
const SEQUENCE_KEYS = ['font-family', 'font-size', 'line-color', 'element-color', 'fill', 'font-color']
const FLOW_SYMBOLS = ['start', 'end', 'condition', 'inputoutput', 'input', 'output', 'operation', 'subroutine', 'parallel']

/** A value written as one quoted string loses its quotes; font lists keep theirs. */
const clean = (v: string) => v.trim().replace(/^(["'])([^"']*)\1$/, '$2')
const num = (v: string): string | number => (/^-?\d+(\.\d+)?$/.test(v) ? Number(v) : v)

/** Diagram options from theme variables (name → value). Without any: the library defaults. */
export function diagramOptions(vars: Record<string, string>): DiagramOptions {
  let themeVariables: Record<string, unknown> | undefined
  let sequence: Record<string, string | number> | undefined
  let flow: Record<string, unknown> | undefined
  for (const [prop, value] of Object.entries(vars)) {
    const raw = clean(value)
    if (!raw) continue
    if (prop.startsWith(MERMAID_VAR)) {
      const path = prop.slice(MERMAID_VAR.length).split('-')
      let at = (themeVariables ??= {})
      for (const key of path.slice(0, -1)) at = (at[key] ??= {}) as Record<string, unknown>
      at[path[path.length - 1]] = raw === 'true' ? true : raw === 'false' ? false : raw
    } else if (prop.startsWith('--sequence-')) {
      const key = prop.slice('--sequence-'.length)
      if (SEQUENCE_KEYS.includes(key)) (sequence ??= {})[key] = num(raw)
    } else if (prop.startsWith('--flow-')) {
      const key = prop.slice('--flow-'.length)
      const sym = FLOW_SYMBOLS.find((s) => key.startsWith(s + '-'))
      flow ??= {}
      if (sym) {
        const symbols = ((flow.symbols as Record<string, Record<string, unknown>>) ??= {})
        ;(symbols[sym] ??= {})[key.slice(sym.length + 1)] = num(raw)
      } else flow[key] = num(raw)
    }
  }
  return {
    theme: clean(vars['--mermaid-theme'] ?? '') || 'default',
    themeVariables,
    sequenceTheme: clean(vars['--sequence-theme'] ?? '') || 'simple',
    sequence,
    flow,
  }
}
