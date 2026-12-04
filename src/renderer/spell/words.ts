// Words to check in a text block's Markdown source. Code spans, math, HTML tags, URLs,
// link destinations, footnote marks, emoji shortcodes and entities are never checked.

const SKIP = new RegExp(
  [
    '(`+)[\\s\\S]*?\\1', // inline code
    '\\$\\$[\\s\\S]*?\\$\\$|\\$[^$\\n]+\\$|\\\\\\([\\s\\S]*?\\\\\\)', // math
    '<[^>\\n]*>', // HTML tags, autolinks
    '\\]\\([^)\\n]*\\)|\\]\\[[^\\]\\n]*\\]', // link destinations and references
    '\\[\\^[^\\]\\n]*\\]', // footnote marks
    '\\b(?:https?|ftp|file|mailto):[^\\s)>\\]]+|\\bwww\\.[^\\s)>\\]]+', // bare URLs
    '[\\w.+-]+@[\\w-]+\\.[\\w.-]+', // e-mail addresses
    ':[a-z0-9_+-]+:', // emoji shortcodes
    '&#?\\w+;', // entities
  ].join('|'),
  'gu',
)
const WORD = /\p{L}[\p{L}\p{M}'’]*/gu

export interface WordAt {
  word: string
  /** offset in the text */
  from: number
  to: number
}

/** Words of `text` worth checking, with their offsets. */
export function wordsOf(text: string): WordAt[] {
  const skip: [number, number][] = []
  for (const m of text.matchAll(SKIP)) skip.push([m.index!, m.index! + m[0].length])
  const out: WordAt[] = []
  let k = 0
  for (const m of text.matchAll(WORD)) {
    const word = m[0].replace(/['’]+$/, '')
    const from = m.index!
    const to = from + word.length
    while (k < skip.length && skip[k][1] <= from) k++
    if (k < skip.length && skip[k][0] < to) continue
    // single letters and acronyms (NASA, PDFs) stay unchecked
    if (word.length < 2 || /^\p{Lu}+s?$/u.test(word)) continue
    // a word glued to digits or underscores (v2beta, snake_case) is not prose
    if (/[\d_]/.test(text[from - 1] ?? '') || /[\d_]/.test(text[to] ?? '')) continue
    out.push({ word, from, to })
  }
  return out
}

/**
 * Automatic correction only where the intent is clear: a letter case slip, two swapped
 * neighbouring letters, or a single suggestion. Otherwise the word stays as typed.
 */
export function autoCorrection(word: string, suggestions: string[]): string | null {
  const lower = word.toLowerCase()
  const caseOnly = suggestions.find((s) => s.toLowerCase() === lower)
  if (caseOnly) return caseOnly
  const swapped = suggestions.find((s) => {
    if (s.length !== word.length) return false
    const diff = [...s].flatMap((c, i) => (c === word[i] ? [] : [i]))
    return diff.length === 2 && diff[1] === diff[0] + 1 && s[diff[0]] === word[diff[1]] && s[diff[1]] === word[diff[0]]
  })
  if (swapped) return swapped
  return suggestions.length === 1 ? suggestions[0] : null
}
