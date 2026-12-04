import { afterEach, describe, expect, it } from 'vitest'
import en from '../src/i18n/en'
import de from '../src/i18n/de'
import { formatDate, formatNumber, language, menuLabel, plural, setLanguage, t, tIn, toLanguage } from '../src/i18n'
import { mergePrefs } from '../src/prefs/merge'

afterEach(() => setLanguage('en'))

describe('i18n', () => {
  it('English is the default', () => {
    expect(language()).toBe('en')
    expect(t('menu.file.save')).toBe('Save')
    expect(t('files.untitled')).toBe('Untitled')
  })

  it('German after setLanguage', () => {
    setLanguage('de')
    expect(t('menu.file.save')).toBe('Speichern')
    expect(t('dialogs.saveChanges', { name: 'a.md' })).toBe('Änderungen an „a.md“ speichern?')
  })

  it('stored values: only "de" is German, the old "system" is English', () => {
    expect(toLanguage('de')).toBe('de')
    expect(toLanguage('system')).toBe('en')
    expect(toLanguage(undefined)).toBe('en')
    expect(mergePrefs({ general: { language: 'system' } }).general.language).toBe('en')
    expect(mergePrefs({ general: { language: 'de' } }).general.language).toBe('de')
    expect(mergePrefs({}).editor.spellLanguage).toBe('en-US')
  })

  it('variables are filled once, unknown ones stay', () => {
    expect(t('errors.pandocExit', { code: 2, stderr: 'oops {code}' })).toBe('Pandoc ended with error 2:\noops {code}')
    expect(t('menu.paragraph.heading')).toBe('Heading {n}')
  })

  it('plural forms and number format follow the language', () => {
    expect(plural('renderer.footer.wordCount', 1)).toBe('1 word')
    expect(plural('renderer.footer.wordCount', 1234)).toBe('1,234 words')
    setLanguage('de')
    expect(plural('renderer.footer.wordCount', 1)).toBe('1 Wort')
    expect(plural('renderer.footer.wordCount', 1234)).toBe('1.234 Wörter')
    expect(plural('renderer.footer.ofWords', 76, { sel: '2' })).toBe('2 von 76 Wörtern')
    expect(formatNumber(0.5)).toBe('0,5')
  })

  it('dates follow the language', () => {
    const d = new Date(2026, 11, 4)
    expect(formatDate(d, { day: 'numeric', month: 'long', year: 'numeric' })).toBe('December 4, 2026')
    setLanguage('de')
    expect(formatDate(d, { day: 'numeric', month: 'long', year: 'numeric' })).toBe('4. Dezember 2026')
  })

  it('menu labels carry the English label for key bindings', () => {
    setLanguage('de')
    expect(menuLabel('menu.view.focusMode')).toEqual({ label: 'Fokusmodus', labelEn: 'Focus Mode' })
    expect(tIn('en', 'menu.view')).toBe('&View')
  })

  it('German has every English key, no empty text, the same {variables}', () => {
    const vars = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort()
    for (const [area, texts] of Object.entries(en)) {
      const ger = (de as Record<string, Record<string, string>>)[area]
      expect(Object.keys(ger).sort(), area).toEqual(Object.keys(texts).sort())
      for (const [k, v] of Object.entries(texts as Record<string, string>)) {
        expect(ger[k], `${area}.${k}`).not.toBe('')
        expect(vars(ger[k]), `${area}.${k}`).toEqual(vars(v))
      }
    }
  })
})
