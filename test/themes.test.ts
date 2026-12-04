import { describe, it, expect, beforeEach } from 'vitest'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { listThemes, themeUrls, readSettings, writeSettings, installOwnThemes, themeLabel, DEFAULT_SETTINGS } from '../src/main/themes'

let dir: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'bw-themes-'))
})

describe('themes', () => {
  it('lists theme files, not user CSS or folders; user folder wins on equal names', () => {
    const user = join(dir, 'user')
    const extra = join(dir, 'extra')
    mkdirSync(join(user, 'night.css'), { recursive: true }) // a folder named like a theme
    mkdirSync(extra)
    for (const f of ['blattwerk.css', 'base.user.css', 'blattwerk.user.css', 'github.css']) writeFileSync(join(user, f), '')
    for (const f of ['github.css', 'night.css', 'Readme.md']) writeFileSync(join(extra, f), '')
    const t = listThemes({ user, extra })
    expect(t.map((x) => `${x.name}@${x.source}`)).toEqual(['blattwerk@user', 'github@user', 'night@extra'])
  })
  it('URLs in loading order, user CSS only when present', () => {
    const user = join(dir, 'u')
    mkdirSync(user)
    writeFileSync(join(user, 'base.user.css'), '')
    const t = { name: 'night', label: 'Night', source: 'extra' as const }
    expect(themeUrls({ user }, t)).toEqual({ theme: 'theme://extra/night.css', baseUser: 'theme://user/base.user.css', themeUser: null })
    writeFileSync(join(user, 'night.user.css'), '')
    expect(themeUrls({ user }, t).themeUser).toBe('theme://user/night.user.css')
  })
  it('labels', () => {
    expect(themeLabel('blattwerk-dark')).toBe('Blattwerk Dark')
    expect(themeLabel('github')).toBe('Github')
  })
  it('settings: defaults when missing or broken, partial files merged', () => {
    const f = join(dir, 'settings.json')
    expect(readSettings(f)).toEqual(DEFAULT_SETTINGS)
    writeFileSync(f, '{kaputt')
    expect(readSettings(f)).toEqual(DEFAULT_SETTINGS)
    writeFileSync(f, '{"theme":{"dark":"night"}}')
    expect(readSettings(f).theme).toEqual({ light: 'blattwerk', dark: 'night' })
    writeSettings(f, { theme: { light: 'github', dark: 'night' } })
    expect(readSettings(f).theme.light).toBe('github')
  })
  it('own themes are put into the user folder and kept current', () => {
    const bundled = join(dir, 'b')
    mkdirSync(bundled)
    writeFileSync(join(bundled, 'blattwerk.css'), 'v2')
    const user = join(dir, 'cfg/themes')
    installOwnThemes(bundled, user)
    expect(readFileSync(join(user, 'blattwerk.css'), 'utf8')).toBe('v2')
    writeFileSync(join(user, 'blattwerk.css'), 'alt')
    installOwnThemes(bundled, user)
    expect(readFileSync(join(user, 'blattwerk.css'), 'utf8')).toBe('v2')
  })
})

describe('writeSettings', () => {
  it('keeps keys owned by other parts of the app', () => {
    const dir = mkdtempSync(join(tmpdir(), 'bw-settings-'))
    const file = join(dir, 'settings.json')
    writeFileSync(file, JSON.stringify({ sidebar: { visible: true }, export: { items: [1] }, theme: { light: 'alt' } }))
    writeSettings(file, { ...DEFAULT_SETTINGS, theme: { ...DEFAULT_SETTINGS.theme } })
    const all = JSON.parse(readFileSync(file, 'utf8'))
    expect(all.sidebar).toEqual({ visible: true })
    expect(all.export).toEqual({ items: [1] })
    expect(all.theme).toEqual(DEFAULT_SETTINGS.theme)
  })
})

describe('Alerts in the own theme', () => {
  const ALERTS = ['note', 'tip', 'important', 'warning', 'caution']
  /** hue in degrees of a #rrggbb colour, null for greys */
  const hue = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    const max = Math.max(r, g, b)
    const d = max - Math.min(r, g, b)
    if (d < 0.04) return null
    const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4
    return (h * 60 + 360) % 360
  }
  for (const name of ['blattwerk', 'blattwerk-dark']) {
    it(`${name}: each kind its own pastel colour, nothing between red and yellow (ochre, gold, brown, orange)`, () => {
      const css = readFileSync(join(import.meta.dirname, '..', 'themes', name + '.css'), 'utf8')
      const colours = ALERTS.map((a) => {
        const rule = new RegExp(`#write \\.md-alert-${a} \\{([^}]*)\\}`).exec(css)
        expect(rule, a).not.toBeNull()
        const hexes = rule![1].match(/#[0-9a-f]{6}/gi) ?? []
        expect(hexes.length, a).toBeGreaterThanOrEqual(3) // title, border, background
        for (const h of hexes) {
          const x = hue(h)
          if (x !== null) expect(x < 15 || x > 75, `${a} ${h} (${Math.round(x)}°)`).toBe(true)
        }
        return hexes.join()
      })
      expect(new Set(colours).size).toBe(ALERTS.length)
    })
  }
})

describe('Ligatures in the own theme', () => {
  for (const name of ['blattwerk', 'blattwerk-dark']) {
    it(`${name}: monospace without ligatures (code blocks, inline code, source code mode)`, () => {
      const css = readFileSync(join(import.meta.dirname, '..', 'themes', name + '.css'), 'utf8')
      const rule = /([^{}]*)\{[^}]*font-variant-ligatures:\s*none[^}]*\}/.exec(css)
      expect(rule).not.toBeNull()
      for (const sel of ['code', 'pre.md-fences', '#typora-source']) expect(rule![1], sel).toContain(sel)
    })
  }
})
