import { beforeAll, afterAll } from 'vitest'
import { mathOptions } from '../../src/editor/nodes/options'
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { collectRenderables, renderMarkdown } from '../../src/main/export/markdown'
import { prepareRenderers, type RenderRequest, type RenderResponse } from '../../src/main/export/prerender'

const CORPUS = join(__dirname, '../corpus')
const read = (f: string) => readFileSync(join(CORPUS, f), 'utf8')

/** Stands in for the window: every formula and diagram becomes a recognisable SVG. */
const fake = async (req: RenderRequest): Promise<RenderResponse> => ({
  math: req.math.map((m, i) => (m.tex.includes('\\frac{1}{') && !m.tex.includes('}{3}') ? { error: 'Fehler' } : { html: `<mjx-container jax="SVG"${m.display ? ' display="true"' : ''}><svg data-n="${i}"><path d="M0 0"/></svg></mjx-container>` })),
  diagrams: req.diagrams.map((d, i) => (d.code.trim().endsWith('-->') ? { error: 'Parse error' } : { svg: `<svg data-d="${i}" data-lang="${d.lang}"><path d="M1 1"/></svg>` })),
})

// the corpus case uses `$…$` formulas: switched on for these tests
beforeAll(() => {
  mathOptions.inlineDollar = true
})
afterAll(() => {
  mathOptions.inlineDollar = false
})

describe('Formulas and diagrams for the export', () => {
  it('collects in document order', () => {
    const m = collectRenderables(read('05-math.md'))
    expect(m.math.filter((x) => x.display).length).toBe(4) // three $$ blocks, one math fence
    expect(m.math.some((x) => !x.display && x.tex === 'a + b')).toBe(true) // \(a + b\)
    const d = collectRenderables(read('06-diagrams.md'))
    expect(d.diagrams.map((x) => x.lang)).toEqual(['mermaid', 'mermaid', 'mermaid', 'sequence', 'flow', 'mermaid'])
  })

  it('puts in SVG instead of TeX source, errors fall back to the source', async () => {
    const src = read('05-math.md')
    const r = await prepareRenderers(src, fake)
    const body = renderMarkdown(src, { renderers: r }).body
    expect(body).toContain('<div class="md-math-block" mdtype="math_block"><mjx-container jax="SVG" display="true"><svg data-n="3">')
    expect(body).not.toContain('\\int_0^1')
    expect(body).not.toContain('\\begin{aligned}')
    expect(body).toContain('<span class="math inline">$\\frac{1}{$</span>')
  })

  it('diagrams as SVG, a broken one stays a code block', async () => {
    const src = read('06-diagrams.md')
    const body = renderMarkdown(src, { renderers: await prepareRenderers(src, fake) }).body
    expect(body.match(/<div class="md-diagram" lang="mermaid"><svg/g)?.length).toBe(3)
    expect(body).toContain('<div class="md-diagram" lang="sequence"><svg data-d="3"')
    expect(body).toContain('<div class="md-diagram" lang="flow"><svg data-d="4"')
    expect(body).toContain('<pre class="md-fences mock-cm" lang="mermaid"')
  })

  it('nothing to render or the window does not answer: default output', async () => {
    expect(await prepareRenderers('# nur Text\n', fake)).toBeUndefined()
    expect(await prepareRenderers('$$\nx\n$$\n', () => Promise.reject(new Error('weg')))).toBeUndefined()
  })
})
