// Inline formulas `\(…\)` (and `$…$` when switched on): rendered one by one, cached by source.
// The decorations show the picture; a finished rendering asks for new decorations.

import { texToSvg, type TexResult } from './mathjax'

const inlineCache = new Map<string, TexResult>()
const inlineWaiting = new Set<string>()

/** Rendered inline formula, or undefined while it is being rendered (`done` is called then). */
export function inlineMath(tex: string, done: () => void): TexResult | undefined {
  const hit = inlineCache.get(tex)
  if (hit || inlineWaiting.has(tex)) return hit
  inlineWaiting.add(tex)
  texToSvg([{ tex, display: false }]).then(([r]) => {
    inlineWaiting.delete(tex)
    inlineCache.set(tex, r)
    done()
  })
  return undefined
}
