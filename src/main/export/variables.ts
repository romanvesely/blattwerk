// Export variables: ${name} placeholders in header/footer, custom commands and paths.

import { basename, dirname, extname } from 'node:path'

export type Vars = Record<string, string>

/** Scalar YAML values as text; lists joined with ", "; nested objects are left out. */
export function yamlVars(meta: Record<string, unknown>): Vars {
  const out: Vars = {}
  for (const [k, v] of Object.entries(meta)) {
    if (v == null) continue
    if (Array.isArray(v)) {
      if (v.every((x) => typeof x !== 'object' || x instanceof Date)) out[k] = v.map(scalar).join(', ')
    } else if (typeof v !== 'object' || v instanceof Date) out[k] = scalar(v)
  }
  return out
}

function scalar(v: unknown) {
  if (v instanceof Date) return isoDate(v)
  return String(v)
}

/** Local date as YYYY-MM-DD. */
export function isoDate(d: Date) {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

export interface VarSource {
  meta: Record<string, unknown>
  /** document title (YAML title or first heading) */
  title: string
  currentPath: string | null
  outputPath?: string | null
  now?: Date
}

/** All variables of an export: YAML keys first, the fixed names win over equal YAML keys except title/author. */
export function exportVars(s: VarSource): Vars {
  const y = yamlVars(s.meta)
  const fixed: Vars = {
    today: isoDate(s.now ?? new Date()),
    currentPath: s.currentPath ?? '',
    currentFolder: s.currentPath ? dirname(s.currentPath) : '',
    currentFileName: s.currentPath ? basename(s.currentPath, extname(s.currentPath)) : '',
    outputPath: s.outputPath ?? '',
    outputFolder: s.outputPath ? dirname(s.outputPath) : '',
  }
  return { ...y, ...fixed, title: y.title ?? s.title, author: y.author ?? '' }
}

/** Replaces ${name}; unknown names stay as written. `wrap` transforms each inserted value (escaping). */
export function expandVars(template: string, vars: Vars, wrap: (value: string, name: string) => string = (v) => v): string {
  return template.replace(/\$\{([^}]+)\}/g, (m, name: string) => {
    const k = name.trim()
    return Object.prototype.hasOwnProperty.call(vars, k) ? wrap(vars[k], k) : m
  })
}
