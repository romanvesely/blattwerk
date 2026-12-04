// Spell checking with Hunspell dictionaries through nspell. Chromium's own checker
// needs .bdic files from Google's servers under Linux, so it is not used.
// Dictionaries: the system's (/usr/share/hunspell, e.g. package hunspell-de), else the npm packages
// dictionary-de / dictionary-en. Learned words: dictionary.txt in the settings folder, one per line.

import nspell from 'nspell'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

/** Dictionaries; their names are the texts files.dictionary.<id>. */
export const SPELL_LANGUAGES: { id: 'de-DE' | 'en-US'; system: string; npm: string }[] = [
  { id: 'de-DE', system: 'de_DE', npm: 'dictionary-de' },
  { id: 'en-US', system: 'en_US', npm: 'dictionary-en' },
]

type Checker = ReturnType<typeof nspell>

export class Spell {
  private checkers = new Map<string, Checker | null>()
  private learned: Set<string>

  constructor(
    private wordFile: string,
    private dicDirs: { system: string; npm: string },
  ) {
    this.learned = new Set(existsSync(wordFile) ? readFileSync(wordFile, 'utf8').split(/\r?\n/).filter(Boolean) : [])
  }

  /** Where the dictionary of `lang` comes from, or null. */
  source(lang: string): { aff: string; dic: string } | null {
    const l = SPELL_LANGUAGES.find((x) => x.id === lang)
    if (!l) return null
    const sys = { aff: join(this.dicDirs.system, l.system + '.aff'), dic: join(this.dicDirs.system, l.system + '.dic') }
    if (existsSync(sys.aff) && existsSync(sys.dic)) return sys
    const pkg = { aff: join(this.dicDirs.npm, l.npm, 'index.aff'), dic: join(this.dicDirs.npm, l.npm, 'index.dic') }
    return existsSync(pkg.aff) && existsSync(pkg.dic) ? pkg : null
  }

  private checker(lang: string): Checker | null {
    if (!this.checkers.has(lang)) {
      const src = this.source(lang)
      this.checkers.set(lang, src ? nspell(readFileSync(src.aff), readFileSync(src.dic)) : null)
    }
    return this.checkers.get(lang)!
  }

  available(lang: string) {
    return !!this.source(lang)
  }

  correct(lang: string, word: string): boolean {
    if (this.learned.has(word)) return true
    const c = this.checker(lang)
    if (!c) return true
    return c.correct(word)
  }

  /** The misspelled ones among `words`. */
  check(lang: string, words: string[]): string[] {
    return [...new Set(words)].filter((w) => !this.correct(lang, w))
  }

  suggest(lang: string, word: string): string[] {
    // compound fragments ("Fehl-") are no help as a replacement
    return (this.checker(lang)?.suggest(word) ?? []).filter((s) => !/-$/.test(s)).slice(0, 8)
  }

  isLearned(word: string) {
    return this.learned.has(word)
  }

  learn(word: string) {
    this.learned.add(word)
    this.saveWords()
  }

  unlearn(word: string) {
    this.learned.delete(word)
    this.saveWords()
  }

  private saveWords() {
    mkdirSync(dirname(this.wordFile), { recursive: true })
    writeFileSync(this.wordFile, [...this.learned].sort().join('\n') + '\n')
  }
}
