// Stored prefs -> complete Prefs: unknown keys are dropped, values of the wrong type or outside
// a select's options fall back to the default. Missing sections and keys get defaults.

import { DEFAULT_PREFS, type Prefs } from './schema'
import { prefControls } from './form'

type Rec = Record<string, unknown>
const isRec = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v)

let allowed: Map<string, Set<unknown>> | null = null
function options(path: string) {
  if (!allowed) {
    allowed = new Map()
    for (const c of prefControls()) if (c.kind === 'select') allowed.set(c.path, new Set(c.options.map((o) => o[0])))
  }
  return allowed.get(path)
}

/** Is `value` acceptable for "section.key"? */
export function validPref(path: string, value: unknown): boolean {
  const [s, k] = path.split('.')
  const def = (DEFAULT_PREFS as unknown as Record<string, Rec>)[s]?.[k]
  if (def === undefined || typeof value !== typeof def) return false
  if (typeof value === 'number' && !Number.isFinite(value)) return false
  const opts = options(path)
  return !opts || opts.has(value)
}

export function mergePrefs(stored: unknown): Prefs {
  const out = structuredClone(DEFAULT_PREFS) as unknown as Record<string, unknown>
  if (!isRec(stored)) return out as unknown as Prefs
  for (const [s, defSec] of Object.entries(DEFAULT_PREFS)) {
    const src = stored[s]
    if (s === 'hiddenNotices') {
      if (Array.isArray(src)) out[s] = src.filter((x) => typeof x === 'string')
      continue
    }
    if (!isRec(src)) continue
    const sec = out[s] as Rec
    for (const k of Object.keys(defSec as Rec)) if (k in src && validPref(`${s}.${k}`, src[k])) sec[k] = src[k]
  }
  // the old value 'system' (and anything else unknown) counts as English
  const general = out.general as Rec
  if (general.language !== 'de') general.language = 'en'
  return out as unknown as Prefs
}
