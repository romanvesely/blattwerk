// Stylesheets for a self-contained export: local @import inlined, local url() as data URI,
// `@include-when-export url(…)` (theme fonts only meant for export) turned into @import.

import { existsSync, readFileSync, statSync } from 'node:fs'
import { dirname, extname, join, resolve } from 'node:path'
import type { ThemeDirs, ThemeInfo } from '../themes'
import { DIAGRAM_VAR } from '../../editor/render/diagram-theme'

const MIME: Record<string, string> = {
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.eot': 'application/vnd.ms-fontobject',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.css': 'text/css',
}

const isRemote = (u: string) => /^[a-z][a-z0-9+.-]*:/i.test(u) || u.startsWith('//') || u.startsWith('#')

function localFile(base: string, u: string): string | null {
  if (isRemote(u)) return null
  const p = resolve(base, decodeURIComponent(u.split(/[?#]/)[0]))
  return existsSync(p) && statSync(p).isFile() ? p : null
}

const unquote = (s: string) => s.trim().replace(/^(['"])(.*)\1$/, '$2')

/** CSS text of `file`, self-contained. Remote @imports are moved to the top (CSS requires that). */
export function inlineCss(file: string, seen = new Set<string>()): string {
  if (seen.has(file)) return ''
  seen.add(file)
  const base = dirname(file)
  let css = readFileSync(file, 'utf8')
  const imports: string[] = []
  css = css.replace(/@include-when-export\s+(url\([^)]*\)|"[^"]*"|'[^']*')\s*;?/g, (_m, u: string) => `@import ${u};`)
  css = css.replace(/@import\s+(?:url\(\s*([^)]*?)\s*\)|("[^"]*"|'[^']*'))([^;]*);/g, (m, a: string | undefined, b: string | undefined, media: string) => {
    const u = unquote(a ?? b ?? '')
    const local = localFile(base, u)
    if (!local) {
      imports.push(m)
      return ''
    }
    const inner = inlineCss(local, seen)
    return media.trim() ? `@media ${media.trim()} {\n${inner}\n}` : inner
  })
  css = css.replace(/url\(\s*([^)]*?)\s*\)/g, (m, raw: string) => {
    const u = unquote(raw)
    const local = localFile(base, u)
    if (!local) return m
    const mime = MIME[extname(local).toLowerCase()] ?? 'application/octet-stream'
    return `url("data:${mime};base64,${readFileSync(local).toString('base64')}")`
  })
  // nested inlined sheets may have hoisted their own remote imports into the middle
  const nested: string[] = []
  css = css.replace(/^@import [^;]+;\s*$/gm, (m) => (nested.push(m.trim()), ''))
  return [...imports, ...nested].map((i) => i + '\n').join('') + css
}

export interface SheetFiles {
  base: string
  theme: string | null
  baseUser: string | null
  themeUser: string | null
}

/** Files in loading order for a theme: base, theme, base.user.css, {theme}.user.css. */
export function sheetFiles(baseCss: string, dirs: ThemeDirs, theme: ThemeInfo | undefined): SheetFiles {
  const user = (f: string) => (existsSync(join(dirs.user, f)) ? join(dirs.user, f) : null)
  const dir = theme ? dirs[theme.source] : undefined
  return {
    base: baseCss,
    theme: theme && dir ? join(dir, `${theme.name}.css`) : null,
    baseUser: user('base.user.css'),
    themeUser: theme ? user(`${theme.name}.user.css`) : null,
  }
}

/**
 * Custom properties set on `:root` (or `html`) outside of @media and other at-rules, in order,
 * later ones winning. `keep` picks the names.
 */
export function rootVars(css: string, keep: RegExp): Record<string, string> {
  const out: Record<string, string> = {}
  css = css.replace(/\/\*[\s\S]*?\*\//g, '')
  let depth = 0
  let start = 0
  let selector = ''
  for (let i = 0; i < css.length; i++) {
    const c = css[i]
    if (c === '"' || c === "'") {
      const end = css.indexOf(c, i + 1)
      i = end < 0 ? css.length : end
    } else if (c === '{') {
      if (depth === 0) selector = css.slice(start, i).trim()
      depth++
      start = i + 1
    } else if (c === '}') {
      depth = Math.max(0, depth - 1)
      if (depth === 0 && !selector.startsWith('@') && selector.split(',').some((s) => /^(:root|html)$/.test(s.trim()))) {
        for (const m of css.slice(start, i).matchAll(/(--[\w-]+)\s*:\s*((?:"[^"]*"|'[^']*'|[^;"'])*)/g)) {
          if (keep.test(m[1])) out[m[1]] = m[2].trim()
        }
      }
      start = i + 1
    } else if (c === ';' && depth === 0) start = i + 1
  }
  return out
}

/** Diagram variables of an export's sheets (base, theme, user sheets); none without sheets. */
export function diagramVars(sheets: SheetFiles | null): Record<string, string> {
  if (!sheets) return {}
  const files = [sheets.base, sheets.theme, sheets.baseUser, sheets.themeUser].filter((f): f is string => !!f && existsSync(f))
  return Object.assign({}, ...files.map((f) => rootVars(inlineCss(f), DIAGRAM_VAR)))
}
