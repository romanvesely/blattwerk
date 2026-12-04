// Fences with a preview under the code (diagrams, math): `pre.md-fences-advanced` plus
// `div.md-diagram-panel.md-fences-adv-panel` with header, preview and error parts.
// The code block view (code.ts) builds the panel; a registered preview fills it.

export interface FencePanel {
  pre: HTMLElement
  panel: HTMLElement
  header: HTMLElement
  preview: HTMLElement
  error: HTMLElement
}

export interface FencePreview {
  /** the fence content changed (also called once right after creation) */
  update(code: string): void
  destroy(): void
}

export type PreviewFactory = (lang: string, panel: FencePanel) => FencePreview | null

interface Entry {
  factory: PreviewFactory
  /** classes on the pre, e.g. `md-diagram md-fences-advanced` */
  preClass: string
  /** the matching preference is on (else the fence is plain code) */
  when: () => boolean
}

const registry = new Map<string, Entry>()

export function registerPreview(langs: string[], preClass: string, factory: PreviewFactory, when: () => boolean = () => true) {
  for (const l of langs) registry.set(l, { factory, preClass, when })
}

/** First word of the info string, the way the fence's language is read. */
export const fenceLang = (info: string) => info.trim().split(/\s+/)[0] ?? ''

export const previewFor = (info: string): Entry | undefined => {
  const e = registry.get(fenceLang(info).toLowerCase())
  return e?.when() ? e : undefined
}

/** Builds the panel inside `pre` (after the editor) in the order of the DOM sketch. */
export function buildPanel(pre: HTMLElement): FencePanel {
  const div = (cls: string) => {
    const d = document.createElement('div')
    d.className = cls
    return d
  }
  const panel = div('md-diagram-panel md-fences-adv-panel')
  const header = div('md-diagram-panel-header md-fences-adv-panel-header')
  const preview = div('md-diagram-panel-preview md-fences-adv-panel-preview')
  const error = div('md-diagram-panel-error md-fences-adv-panel-error')
  panel.append(header, preview, error)
  panel.setAttribute('contenteditable', 'false')
  pre.appendChild(panel)
  return { pre, panel, header, preview, error }
}
