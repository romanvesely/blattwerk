// Diagram colours for an export: variables from the export theme's CSS, turned into options.
import { describe, it, expect } from 'vitest'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { diagramVars, rootVars } from '../../src/main/export/css'
import { prepareRenderers, type RenderRequest } from '../../src/main/export/prerender'
import { DIAGRAM_VAR, diagramOptions } from '../../src/editor/render/diagram-theme'

const ROOT = join(__dirname, '../..')
const BASE = join(ROOT, 'src/renderer/base.css')
const sheets = (theme: string | null) => ({ base: BASE, theme, baseUser: null, themeUser: null })

describe('Variables from theme CSS', () => {
  it('only :root and html, not in @media or other rules; later ones win', () => {
    const css = `/* :root { --flow-fill: #kommentar; } */
@import url("x.css");
:root { --mermaid-theme: base; --bg-color: #fff; --flow-fill: #111; }
a[title="{"] { --flow-fill: #a; }
@media (prefers-color-scheme: dark) { :root { --flow-fill: #dunkel; } }
html, body { --sequence-font-family: "Inter", 'Noto Sans', sans-serif; --flow-line-color: #8d73b8 }
#write { --flow-fill: #write; }
:root { --flow-fill: #222; }`
    expect(rootVars(css, DIAGRAM_VAR)).toEqual({
      '--mermaid-theme': 'base',
      '--flow-fill': '#222',
      '--sequence-font-family': `"Inter", 'Noto Sans', sans-serif`,
      '--flow-line-color': '#8d73b8',
    })
  })

  it('own theme: base scheme, pastels for Mermaid, sequence and flowchart', () => {
    for (const name of ['blattwerk', 'blattwerk-dark']) {
      const o = diagramOptions(diagramVars(sheets(join(ROOT, 'themes', name + '.css'))))
      expect(o.theme).toBe('base')
      expect(o.themeVariables).toMatchObject({ primaryBorderColor: '#b99ae0', xyChart: { titleColor: expect.any(String) } })
      expect(o.sequence).toMatchObject({ 'font-family': expect.stringContaining('Inter'), 'font-size': 15, 'element-color': '#b99ae0' })
      expect(o.flow).toMatchObject({ 'line-width': 2, 'element-color': '#b99ae0', symbols: { start: { fill: expect.any(String) }, condition: { fill: expect.any(String) } } })
    }
  })

  it('theme without variables and plain HTML: defaults', () => {
    const dir = mkdtempSync(join(tmpdir(), 'bw-vars-'))
    const plain = join(dir, 'third-party.css')
    writeFileSync(plain, ':root { --bg-color: #fff; --text-color: #333; }\n#write { max-width: 860px; }\n')
    expect(diagramOptions(diagramVars(sheets(plain)))).toEqual({ theme: 'default', sequenceTheme: 'simple', themeVariables: undefined, sequence: undefined, flow: undefined })
    expect(diagramVars(null)).toEqual({})
  })

  it('user CSS overrides the theme', () => {
    const dir = mkdtempSync(join(tmpdir(), 'bw-vars-'))
    const user = join(dir, 'blattwerk.user.css')
    writeFileSync(user, ':root { --flow-line-color: #ff00ff; }\n')
    const vars = diagramVars({ ...sheets(join(ROOT, 'themes/blattwerk.css')), themeUser: user })
    expect(vars['--flow-line-color']).toBe('#ff00ff')
  })
})

describe('Diagram options', () => {
  it('sequence: only known keys, numbers as numbers; flowchart: symbol prefix nests', () => {
    const o = diagramOptions({
      '--sequence-theme': 'hand',
      '--sequence-font-size': ' 15',
      '--sequence-line-color': '#8d73b8',
      '--sequence-unbekannt': 'x',
      '--flow-line-width': '2',
      '--flow-fill': '#fdfbfe',
      '--flow-start-fill': '#fbe3f0',
      '--flow-condition-element-color': '#b99ae0',
      '--flow-yes-text': '"ja"',
    })
    expect(o.sequenceTheme).toBe('hand')
    expect(o.sequence).toEqual({ 'font-size': 15, 'line-color': '#8d73b8' })
    expect(o.flow).toEqual({
      'line-width': 2,
      fill: '#fdfbfe',
      'yes-text': 'ja',
      symbols: { start: { fill: '#fbe3f0' }, condition: { 'element-color': '#b99ae0' } },
    })
  })

  it('the render job carries the variables only when there are any', async () => {
    const seen: RenderRequest[] = []
    const render = async (req: RenderRequest) => (seen.push(req), { math: [], diagrams: req.diagrams.map(() => ({ svg: '<svg/>' })) })
    const src = '```flow\nst=>start: A\n```\n'
    await prepareRenderers(src, render, { '--flow-fill': '#fff' })
    await prepareRenderers(src, render, {})
    await prepareRenderers(src, render)
    expect(seen.map((r) => r.vars)).toEqual([{ '--flow-fill': '#fff' }, undefined, undefined])
  })
})
