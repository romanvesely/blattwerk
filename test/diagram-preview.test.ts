// @vitest-environment jsdom
// Diagram preview under a fence: first picture at once, typing waits, errors keep the last picture.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

vi.mock('../src/editor/render/diagrams', () => ({
  renderDiagram: vi.fn(async (lang: string, code: string, opts: { theme?: string }) => {
    if (code.includes('kaputt')) throw new Error('Parse error on line 2')
    return { svg: `<svg data-lang="${lang}" data-theme="${opts.theme}"><text>${code}</text></svg>`, mermaidType: lang === 'mermaid' ? 'flowchart-v2' : undefined }
  }),
}))

import { buildPanel, previewFor } from '../src/editor/nodes/advanced'
import '../src/editor/nodes/diagram'
import { renderDiagram } from '../src/editor/render/diagrams'

const flush = () => vi.advanceTimersByTimeAsync(1)

function make(lang: string) {
  const pre = document.createElement('pre')
  document.body.appendChild(pre)
  const entry = previewFor(lang)!
  const panel = buildPanel(pre)
  const preview = entry.factory(lang, panel)!
  return { pre, panel, preview, entry }
}

describe('Diagram preview', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    vi.mocked(renderDiagram).mockClear()
  })
  afterEach(() => vi.useRealTimers())

  it('mermaid, sequence, flow are registered, other languages are not', () => {
    for (const l of ['mermaid', 'sequence', 'flow']) expect(previewFor(l)?.preClass).toBe('md-diagram md-fences-advanced')
    expect(previewFor('js')).toBeUndefined()
  })

  it('first picture at once, then debounced; an error keeps the last picture', async () => {
    const { pre, panel, preview } = make('mermaid')
    expect(panel.panel.className).toBe('md-diagram-panel md-fences-adv-panel')
    preview.update('graph TD\nA-->B')
    await vi.advanceTimersByTimeAsync(0)
    await flush()
    expect(panel.preview.innerHTML).toContain('data-lang="mermaid"')
    expect(panel.preview.innerHTML).toContain('data-theme="default"')
    expect(pre.getAttribute('mermaid-type')).toBe('flowchart-v2')

    preview.update('graph TD\nA-->C')
    preview.update('graph TD\nkaputt')
    expect(renderDiagram).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(300)
    await flush()
    expect(renderDiagram).toHaveBeenCalledTimes(2)
    expect(panel.error.textContent).toBe('Parse error on line 2')
    expect(panel.preview.innerHTML).toContain('A--&gt;B')

    preview.update('graph TD\nA-->D')
    await vi.advanceTimersByTimeAsync(300)
    await flush()
    expect(panel.error.textContent).toBe('')
    expect(panel.preview.innerHTML).toContain('A--&gt;D')
    preview.destroy()
  })

  it('theme from --mermaid-theme', async () => {
    document.documentElement.style.setProperty('--mermaid-theme', 'dark')
    const { panel, preview } = make('mermaid')
    preview.update('graph TD\nA-->B')
    await vi.advanceTimersByTimeAsync(0)
    await flush()
    expect(panel.preview.innerHTML).toContain('data-theme="dark"')
    document.documentElement.style.removeProperty('--mermaid-theme')
    preview.destroy()
  })

  it('empty fence: no picture, no error', async () => {
    const { panel, preview } = make('flow')
    preview.update('   ')
    await vi.advanceTimersByTimeAsync(0)
    expect(renderDiagram).not.toHaveBeenCalled()
    expect(panel.preview.innerHTML).toBe('')
    preview.destroy()
  })
})

describe('Mermaid colours from the theme', () => {
  it('--mermaid-var-* become themeVariables, a hyphen nests, true/false become booleans', async () => {
    const { styleVars } = await import('../src/editor/nodes/diagram')
    const { diagramOptions } = await import('../src/editor/render/diagram-theme')
    const props: Record<string, string> = {
      '--bg-color': '#fff',
      '--mermaid-theme': 'base',
      '--mermaid-var-pie1': ' #c9b3ea',
      '--mermaid-var-darkMode': 'true',
      '--mermaid-var-xyChart-plotColorPalette': '#a,#b',
      '--mermaid-var-fontFamily': '"Inter", sans-serif',
    }
    const names = Object.keys(props)
    const style = Object.assign(names.slice(), { getPropertyValue: (p: string) => props[p] ?? '' }) as unknown as CSSStyleDeclaration
    const vars = styleVars(style)
    expect(vars['--bg-color']).toBeUndefined()
    const o = diagramOptions(vars)
    expect(o.theme).toBe('base')
    expect(o.themeVariables).toEqual({ pie1: '#c9b3ea', darkMode: true, xyChart: { plotColorPalette: '#a,#b' }, fontFamily: '"Inter", sans-serif' })
  })

  it('without --mermaid-var-* (themes without variables) the Mermaid default stays', async () => {
    const { styleVars } = await import('../src/editor/nodes/diagram')
    const { diagramOptions } = await import('../src/editor/render/diagram-theme')
    const style = Object.assign(['--mermaid-theme'], { getPropertyValue: () => 'default' }) as unknown as CSSStyleDeclaration
    expect(diagramOptions(styleVars(style))).toEqual({ theme: 'default', sequenceTheme: 'simple', themeVariables: undefined, sequence: undefined, flow: undefined })
  })
})
