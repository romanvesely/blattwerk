// UI texts in English (default) and German. Texts live per area and language in en/<area>.ts and
// de/<area>.ts; the English files define the keys, the German ones must have every key.
//
//   t('menu.file.save')                      -> "Save" (English) or the German text
//   t('dialogs.saveChanges', { name })       -> {name} in the text is replaced
//   plural('renderer.footer.wordCount', n)   -> picks the key ending .one / .other for n
//
// The main process sets the language once at startup from the preference general.language
// (a change takes effect after a restart). A renderer picks it up from the preload
// (window.blattwerk.language) on first use; setLanguage() overrides it, e.g. in tests.

import en from './en'
import de from './de'

export type Lang = 'en' | 'de'
type Dict = typeof en
type Area = keyof Dict
export type Key = { [A in Area]: `${A}.${Extract<keyof Dict[A], string>}` }[Area]
/** Keys that have plural forms (`<key>.one`, `<key>.other`), without the suffix. */
export type PluralKey = Key extends infer K ? (K extends `${infer B}.other` ? B : never) : never
export type Vars = Record<string, string | number>

const DICTS: Record<Lang, Dict> = { en, de }
const LOCALES: Record<Lang, string> = { en: 'en-US', de: 'de-DE' }

let current: Lang | null = null

/** Stored preference value -> language; anything unknown (also the old 'system') is English. */
export const toLanguage = (v: unknown): Lang => (v === 'de' ? 'de' : 'en')

export function setLanguage(lang: unknown) {
  current = toLanguage(lang)
}

export function language(): Lang {
  if (!current) current = toLanguage((globalThis as { blattwerk?: { language?: unknown } }).blattwerk?.language)
  return current
}

/** BCP 47 locale of the language ("en-US", "de-DE"). */
export const locale = () => LOCALES[language()]

function lookup(lang: Lang, key: string): string | undefined {
  const i = key.indexOf('.')
  return (DICTS[lang][key.slice(0, i) as Area] as Record<string, string> | undefined)?.[key.slice(i + 1)]
}

const fill = (text: string, vars?: Vars) => (vars ? text.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : text)

/** Text of `key` in `lang`. */
export function tIn(lang: Lang, key: Key, vars?: Vars): string {
  return fill(lookup(lang, key) ?? lookup('en', key) ?? key, vars)
}

/** Text of `key` in the current language. */
export function t(key: Key, vars?: Vars): string {
  return tIn(language(), key, vars)
}

/** Plural form of `key` for `n`; `{n}` is the formatted number. */
export function plural(key: PluralKey, n: number, vars?: Vars): string {
  const lang = language()
  const form = new Intl.PluralRules(LOCALES[lang]).select(n)
  const text = lookup(lang, `${key}.${form}`) ?? lookup(lang, `${key}.other`) ?? key
  return fill(text, { n: formatNumber(n), ...vars })
}

export function formatNumber(n: number, opts?: Intl.NumberFormatOptions): string {
  return new Intl.NumberFormat(locale(), opts).format(n)
}

export function formatDate(d: Date | number, opts?: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat(locale(), opts).format(d)
}

/**
 * Label of a menu item plus its English label. User key bindings in conf.user.json name menu
 * items by their English path ("File>Save"), whatever the UI language (see applyKeyBindings).
 */
export function menuLabel(key: Key, vars?: Vars): { label: string; labelEn: string } {
  return { label: t(key, vars), labelEn: tIn('en', key, vars) }
}
