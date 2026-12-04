// Themes and settings on disk.
//
// Theme folder: <config>/themes (own themes are put there on start, other themes the
// user copies in). Optional extra folder from --theme-dir (tests: BLATTWERK_EXTRA_THEMES,
// read at runtime only). Settings: <config>/settings.json.

import { readFileSync, writeFileSync, readdirSync, existsSync, mkdirSync, statSync, renameSync } from 'node:fs'
import { join } from 'node:path'
import { locale } from '../i18n'

export type Mode = 'light' | 'dark'

export interface Settings {
  theme: Record<Mode, string>
}

export const DEFAULT_SETTINGS: Settings = { theme: { light: 'blattwerk', dark: 'blattwerk-dark' } }

/** Folders themes come from, by URL host of the theme: protocol. */
export interface ThemeDirs {
  user: string
  extra?: string
}

export interface ThemeInfo {
  name: string
  label: string
  source: keyof ThemeDirs
}

export function readSettings(file: string): Settings {
  try {
    const raw = JSON.parse(readFileSync(file, 'utf8'))
    return { theme: { ...DEFAULT_SETTINGS.theme, ...(raw?.theme ?? {}) } }
  } catch {
    return structuredClone(DEFAULT_SETTINGS)
  }
}

/** Replaces only the theme keys; other parts of the app own other keys in the same file. */
export function writeSettings(file: string, s: Settings) {
  let all: Record<string, unknown> = {}
  try {
    all = JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    // missing or unreadable: start empty
  }
  const tmp = file + '.tmp'
  writeFileSync(tmp, JSON.stringify({ ...all, ...s }, null, 2) + '\n')
  renameSync(tmp, file)
}

export function themeLabel(name: string) {
  return name
    .split(/[-_ ]+/)
    .filter(Boolean)
    .map((w) => w[0].toUpperCase() + w.slice(1))
    .join(' ')
}

/** Theme files (`name.css`) in the folders; user CSS files are not themes. On equal names the user folder wins. */
export function listThemes(dirs: ThemeDirs): ThemeInfo[] {
  const seen = new Map<string, ThemeInfo>()
  for (const source of ['user', 'extra'] as const) {
    const dir = dirs[source]
    if (!dir || !existsSync(dir)) continue
    for (const f of readdirSync(dir)) {
      if (!f.endsWith('.css') || f.endsWith('.user.css')) continue
      if (!statSync(join(dir, f)).isFile()) continue
      const name = f.slice(0, -4)
      if (!seen.has(name)) seen.set(name, { name, label: themeLabel(name), source })
    }
  }
  return [...seen.values()].sort((a, b) => a.label.localeCompare(b.label, locale()))
}

/** Stylesheet URLs in loading order after the base: theme, base.user.css, {theme}.user.css. */
export function themeUrls(dirs: ThemeDirs, theme: ThemeInfo | undefined) {
  const userFile = (f: string) => (existsSync(join(dirs.user, f)) ? `theme://user/${encodeURIComponent(f)}` : null)
  return {
    theme: theme ? `theme://${theme.source}/${encodeURIComponent(theme.name)}.css` : null,
    baseUser: userFile('base.user.css'),
    themeUser: theme ? userFile(`${theme.name}.user.css`) : null,
  }
}

/** Puts the own themes into the user folder; they are app-managed (changes go into *.user.css). */
export function installOwnThemes(bundled: string, userDir: string) {
  mkdirSync(userDir, { recursive: true })
  for (const f of readdirSync(bundled)) {
    if (!f.endsWith('.css')) continue
    const src = readFileSync(join(bundled, f))
    const dst = join(userDir, f)
    if (!existsSync(dst) || !readFileSync(dst).equals(src)) writeFileSync(dst, src)
  }
}
