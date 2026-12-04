// Advanced settings in conf.user.json in the settings folder (main/app-dirs.ts): JSON with comments and trailing commas.
// Pure parts (parsing, defaults, key bindings on a menu template); file access is in src/main/conf.ts.

import type { MenuItemConstructorOptions } from 'electron'
import { language, t } from '../i18n'

export interface FontFamilies {
  standard?: string
  serif?: string
  sansSerif?: string
  monospace?: string
}

export interface UserConf {
  /** Chromium default fonts (used where neither theme nor base stylesheet sets a font) */
  defaultFontFamily: FontFamilies
  /** hide the menu bar until Alt is pressed */
  autoHideMenuBar: boolean
  /** web searches for the selection: [label, URL with %s] */
  searchService: [string, string][]
  /** English menu label (or "Menu>Label") -> accelerator; "" removes the shortcut */
  keyBinding: Record<string, string>
  /** extra Chromium switches: ["name"] or ["name", "value"] */
  flags: ([string] | [string, string])[]
  /** minutes between automatic saves (only with auto save on) */
  autoSaveTimer: number
}

export const DEFAULT_CONF: UserConf = {
  defaultFontFamily: { standard: '', serif: '', sansSerif: '', monospace: '' },
  autoHideMenuBar: false,
  // Wikipedia in the UI language
  get searchService(): [string, string][] {
    return [
      ['DuckDuckGo', 'https://duckduckgo.com/?q=%s'],
      ['Wikipedia', `https://${language()}.wikipedia.org/w/index.php?search=%s`],
    ]
  },
  keyBinding: {},
  flags: [],
  autoSaveTimer: 3,
}

/** conf.user.json as written on first use or reset, commented in the UI language. */
export const defaultConfText = () => t('files.confText', { wikipedia: language() })

/** Removes comments and trailing commas outside strings, then parses. */
export function parseJsonc(text: string): unknown {
  let out = ''
  let i = 0
  const n = text.length
  while (i < n) {
    const c = text[i]
    if (c === '"') {
      let j = i + 1
      while (j < n && text[j] !== '"') j += text[j] === '\\' ? 2 : 1
      out += text.slice(i, j + 1)
      i = j + 1
    } else if (c === '/' && text[i + 1] === '/') {
      while (i < n && text[i] !== '\n') i++
    } else if (c === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2)
      i = end < 0 ? n : end + 2
    } else {
      out += c
      i++
    }
  }
  // trailing commas: "," followed only by whitespace before } or ]
  out = out.replace(/,(\s*[}\]])/g, '$1')
  return JSON.parse(out)
}

const isRec = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const isStr = (v: unknown): v is string => typeof v === 'string'

/** Parsed file -> complete UserConf; wrong entries fall back to defaults. */
export function readConf(text: string | null): { conf: UserConf; error: string | null } {
  const conf = structuredClone(DEFAULT_CONF)
  if (text === null) return { conf, error: null }
  let raw: unknown
  try {
    raw = parseJsonc(text)
  } catch (e) {
    return { conf, error: (e as Error).message }
  }
  if (!isRec(raw)) return { conf, error: 'not an object' }
  if (isRec(raw.defaultFontFamily)) {
    for (const k of ['standard', 'serif', 'sansSerif', 'monospace'] as const) {
      const v = raw.defaultFontFamily[k]
      if (isStr(v)) conf.defaultFontFamily[k] = v
    }
  }
  if (typeof raw.autoHideMenuBar === 'boolean') conf.autoHideMenuBar = raw.autoHideMenuBar
  if (Array.isArray(raw.searchService)) {
    conf.searchService = raw.searchService.filter((s): s is [string, string] => Array.isArray(s) && s.length === 2 && isStr(s[0]) && isStr(s[1]))
  }
  if (isRec(raw.keyBinding)) {
    conf.keyBinding = Object.fromEntries(Object.entries(raw.keyBinding).filter(([, v]) => isStr(v))) as Record<string, string>
  }
  if (Array.isArray(raw.flags)) {
    conf.flags = raw.flags.filter((f): f is [string] | [string, string] => Array.isArray(f) && (f.length === 1 || f.length === 2) && f.every(isStr))
  }
  if (typeof raw.autoSaveTimer === 'number' && raw.autoSaveTimer > 0) conf.autoSaveTimer = raw.autoSaveTimer
  return { conf, error: null }
}

/**
 * `text` with the top-level entry `key` set to `value`, comments and layout kept. A missing entry
 * is added at the start of the object. Entries inside comments and strings are not touched.
 */
export function setConfValue(text: string, key: string, value: boolean | number | string): string {
  const json = JSON.stringify(value)
  const n = text.length
  let depth = 0
  let open = -1
  for (let i = 0; i < n; i++) {
    const c = text[i]
    if (c === '/' && text[i + 1] === '/') {
      while (i < n && text[i] !== '\n') i++
    } else if (c === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2)
      i = end < 0 ? n : end + 1
    } else if (c === '"') {
      let j = i + 1
      while (j < n && text[j] !== '"') j += text[j] === '\\' ? 2 : 1
      if (depth === 1 && text.slice(i + 1, j) === key) {
        // replace the literal after the colon
        const m = /^\s*:\s*/.exec(text.slice(j + 1))
        if (m) {
          const start = j + 1 + m[0].length
          const rest = /^(true|false|null|-?[\d.eE+-]+|"(?:[^"\\]|\\.)*")/.exec(text.slice(start))
          if (rest) return text.slice(0, start) + json + text.slice(start + rest[0].length)
        }
      }
      i = j
    } else if (c === '{' || c === '[') {
      if (c === '{' && depth === 0 && open < 0) open = i
      depth++
    } else if (c === '}' || c === ']') depth--
  }
  if (open < 0) return `{\n  ${JSON.stringify(key)}: ${json},\n}\n`
  return text.slice(0, open + 1) + `\n  ${JSON.stringify(key)}: ${json},` + text.slice(open + 1)
}

/** Menu label as the user writes it: without "&", trailing "…"/"...", case-insensitive. */
export const normLabel = (s: string) =>
  s.replace(/&(?!&)/g, '').replace(/\s*(…|\.\.\.)\s*$/, '').trim().toLowerCase()

/** Electron spelling for user accelerators ("Ctrl" stays, "Cmd" -> CmdOrCtrl, "Option" -> Alt). */
export function normAccelerator(a: string): string {
  return a
    .split('+')
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => {
      const l = p.toLowerCase()
      if (l === 'cmd' || l === 'command' || l === 'mod') return 'CmdOrCtrl'
      if (l === 'option' || l === 'opt') return 'Alt'
      if (l === 'control') return 'Ctrl'
      return p
    })
    .join('+')
}

/**
 * Sets the accelerators of `keyBinding` on the menu template (in place) and returns the keys
 * that matched no item. Items are named by their English label (`labelEn`, see menuLabel() in
 * src/i18n), so bindings work in every UI language; items without one (theme names, recent
 * files) by their label. A rebound item registers its accelerator itself, also when the
 * editor handled the old one.
 */
export function applyKeyBindings(template: MenuItemConstructorOptions[], bindings: Record<string, string>): string[] {
  const wanted = new Map(Object.entries(bindings).map(([k, v]) => [k.split('>').map(normLabel).join('>'), v]))
  const used = new Set<string>()
  const walk = (items: MenuItemConstructorOptions[], path: string[]) => {
    for (const item of items) {
      const label = (item as { labelEn?: string }).labelEn ?? item.label
      if (label) {
        const own = normLabel(label)
        // full path, parent>label, or the label alone
        for (const key of [[...path, own].join('>'), [...path.slice(-1), own].join('>'), own]) {
          if (!wanted.has(key)) continue
          const acc = normAccelerator(wanted.get(key)!)
          used.add(key)
          if (acc) {
            item.accelerator = acc
            item.registerAccelerator = true
          } else {
            delete item.accelerator
          }
          break
        }
      }
      if (Array.isArray(item.submenu)) walk(item.submenu, label ? [...path, normLabel(label)] : path)
    }
  }
  walk(template, [])
  return [...wanted.keys()].filter((k) => !used.has(k))
}
