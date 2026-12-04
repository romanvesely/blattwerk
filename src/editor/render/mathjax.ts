// MathJax 4 with SVG output, loaded once in the renderer from the vendor copy (vite.config.ts).
// All calls go through one queue: a call renders its formulas in order from a fresh start
// (texReset), so `\def`/`\newcommand` and equation numbers carry from item to item.

import { mathOptions } from '../nodes/options'
import { t } from '../../i18n'

export interface TexItem {
  tex: string
  display: boolean
}

export type TexResult = { html: string } | { error: string }

interface MathJaxApi {
  tex2svgPromise(tex: string, opts: { display: boolean }): Promise<HTMLElement>
  texReset(start?: number): void
  startup: { promise: Promise<void>; getComponents(): void; makeMethods(): void }
  loader: { load(...names: string[]): Promise<unknown> }
  config: { tex: Record<string, unknown> }
}

/** TeX settings that follow the preferences (equation numbering, physics package). */
export function texConfig() {
  const extra = mathOptions.physics ? ['physics'] : []
  return {
    tags: mathOptions.numbering,
    packages: { '[+]': ['mhchem', ...extra] },
    load: ['[tex]/mhchem', ...extra.map((p) => `[tex]/${p}`)],
    key: mathOptions.numbering + ':' + extra.join(','),
  }
}

/** Key of the settings MathJax was last built with. */
let built = ''

/** Builds the TeX input anew when numbering or packages changed since the last build. */
async function reconfigure(mj: MathJaxApi) {
  const c = texConfig()
  if (c.key === built) return
  await mj.loader.load(...c.load)
  mj.config.tex.tags = c.tags
  mj.config.tex.packages = c.packages
  mj.startup.getComponents()
  mj.startup.makeMethods()
  built = c.key
}

let loading: Promise<MathJaxApi> | null = null

/** Loads MathJax once; rejects where scripts cannot load (jsdom, Node). */
export function loadMathJax(): Promise<MathJaxApi> {
  if (loading) return loading
  loading = new Promise<MathJaxApi>((resolve, reject) => {
    if (typeof document === 'undefined' || /jsdom/i.test(navigator.userAgent)) {
      reject(new Error(t('renderer.math.unavailable')))
      return
    }
    const base = new URL('./vendor/', document.baseURI).href
    const w = window as unknown as { MathJax: unknown }
    const c = texConfig()
    built = c.key
    w.MathJax = {
      loader: {
        // fonts and font extensions (mhchem) from the vendor copy, never from the network
        paths: { mathjax: base + 'mathjax', fonts: base + '@mathjax' },
        load: c.load,
      },
      tex: {
        packages: c.packages,
        tags: c.tags,
        // errors are shown by the editor in the block, not as red formula text
        formatError: (_jax: unknown, err: Error) => {
          throw err
        },
      },
      svg: { fontCache: 'local' },
      options: { enableMenu: false, menuOptions: { settings: { enrich: false, assistiveMml: false, speech: false, braille: false } } },
      startup: {
        typeset: false,
        ready() {
          const mj = w.MathJax as { startup: { defaultReady(): void; promise: Promise<void> } }
          mj.startup.defaultReady()
          mj.startup.promise.then(() => resolve(w.MathJax as MathJaxApi), reject)
        },
      },
    }
    const s = document.createElement('script')
    s.src = base + 'mathjax/tex-svg.js'
    s.async = true
    s.onerror = () => reject(new Error(t('renderer.math.loadFailed')))
    document.head.appendChild(s)
  })
  loading.catch(() => {})
  return loading
}

let queue: Promise<unknown> = Promise.resolve()

const message = (e: unknown) => (e instanceof Error ? e.message : String(e)).replace(/^TeX Error:\s*/, '')

/**
 * Renders formulas in document order from a fresh start (macros from `\def`/`\newcommand`
 * and equation numbers carry from one item to the next). Each result is the outerHTML of a
 * `mjx-container` with a self-contained SVG, or the TeX error message.
 */
export function texToSvg(items: TexItem[]): Promise<TexResult[]> {
  const run = async (): Promise<TexResult[]> => {
    let mj: MathJaxApi
    try {
      mj = await loadMathJax()
      await reconfigure(mj)
    } catch (e) {
      return items.map(() => ({ error: message(e) }))
    }
    mj.texReset()
    const out: TexResult[] = []
    for (const it of items) {
      try {
        const node = await mj.tex2svgPromise(it.tex, { display: it.display })
        out.push({ html: node.outerHTML })
      } catch (e) {
        out.push({ error: message(e) })
      }
    }
    return out
  }
  const p = queue.then(run, run)
  queue = p.catch(() => {})
  return p
}
