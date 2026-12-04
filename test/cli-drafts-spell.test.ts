import { describe, it, expect } from 'vitest'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { parseCli, cliEmpty } from '../src/main/document/cli'
import { Drafts, draftName } from '../src/main/document/drafts'
import { Spell } from '../src/main/document/spell'
import { autoCorrection, wordsOf } from '../src/renderer/spell/words'

describe('Command line', () => {
  const dirs = new Set(['/home/u/notizen', '/home/u'])
  const isDir = (p: string) => dirs.has(p)
  it('files (also missing ones), folders, dot, switches', () => {
    const p = parseCli(['out/main/main.cjs', '--ozone-platform=wayland', 'a.md', 'neu/b.md', '.', 'notizen', '--new', '--reopen-file'], '/home/u', isDir, 'linux')
    expect(p.files).toEqual(['/home/u/a.md', '/home/u/neu/b.md'])
    expect(p.folders).toEqual(['/home/u', '/home/u/notizen'])
    expect(p.newWindow).toBe(true)
    expect(p.reopen).toBe(true)
  })
  it('without arguments the startup setting decides', () => {
    expect(cliEmpty(parseCli(['--theme=github'], '/x', isDir, 'linux'))).toBe(true)
    expect(cliEmpty(parseCli(['--new'], '/x', isDir, 'linux'))).toBe(false)
  })
})

describe('Drafts', () => {
  it('name from date and document name', () => {
    const d = new Date(2026, 11, 3, 9, 5, 7)
    expect(draftName(d, '/a/b/Notiz.md')).toBe('2026-12-03_09-05-07-Notiz.md')
    expect(draftName(d, null)).toBe('2026-12-03_09-05-07-Untitled.md')
  })
  it('write, list (newest first), read, delete', () => {
    const dir = mkdtempSync(join(tmpdir(), 'bw-drafts-'))
    try {
      const d = new Drafts(join(dir, 'drafts'))
      expect(d.list()).toEqual([])
      d.write('2026-12-03_09-05-07-Notiz.md', '\n\n# Titel\nText')
      const l = d.list()
      expect(l).toHaveLength(1)
      expect(l[0]).toMatchObject({ name: 'Notiz', preview: '# Titel' })
      expect(d.read(l[0].file)).toBe('\n\n# Titel\nText')
      expect(() => d.read('../x.md')).toThrow()
      d.remove(l[0].file)
      expect(d.list()).toEqual([])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('Spelling', () => {
  it('checks only running text: no code, no math, no URLs, no link targets', () => {
    const text = 'Ein Fehlr mit `codee` und $x^2 = yy$ und https://beispiel.org/pfadd und [Linktext](datei-namee.md) <span class="klasse">Inhalt</span> :smile: NASA v2beta'
    expect(wordsOf(text).map((w) => w.word)).toEqual(['Ein', 'Fehlr', 'mit', 'und', 'und', 'und', 'Linktext', 'Inhalt'])
    const w = wordsOf(text)[1]
    expect(text.slice(w.from, w.to)).toBe('Fehlr')
  })
  it('automatic correction only in clear cases', () => {
    expect(autoCorrection('wrold', ['wold', 'world'])).toBe('world')
    expect(autoCorrection('berlin', ['Berlin', 'Merlin'])).toBe('Berlin')
    expect(autoCorrection('Fehlr', ['Fehle', 'Fehlt', 'Fehler'])).toBeNull()
    expect(autoCorrection('Hasu', ['Haus'])).toBe('Haus')
    expect(autoCorrection('xyz', [])).toBeNull()
  })
  it('dictionary from npm, suggestions, learn and unlearn', () => {
    const dir = mkdtempSync(join(tmpdir(), 'bw-spell-'))
    try {
      const file = join(dir, 'dictionary.txt')
      const s = new Spell(file, { system: join(dir, 'kein-system'), npm: resolve('node_modules') })
      expect(s.available('de-DE')).toBe(true)
      expect(s.check('de-DE', ['Haus', 'Fehlr', 'Rechtschreibung'])).toEqual(['Fehlr'])
      expect(s.suggest('de-DE', 'Fehlr')).toContain('Fehler')
      expect(s.check('en-US', ['house', 'wrold'])).toEqual(['wrold'])
      s.learn('Blattwerkerei')
      expect(s.correct('de-DE', 'Blattwerkerei')).toBe(true)
      expect(readFileSync(file, 'utf8')).toBe('Blattwerkerei\n')
      s.unlearn('Blattwerkerei')
      expect(s.correct('de-DE', 'Blattwerkerei')).toBe(false)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
