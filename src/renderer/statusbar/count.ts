// Word count for the status bar: counted on the visible text (Markdown characters removed),
// like the reference: whitespace-separated runs are words, every CJK character is a word of its own.

import { md } from '../../editor/md'
import { plural, t } from '../../i18n'

export interface Counts {
  words: number
  /** visible characters without line breaks */
  chars: number
  /** source lines */
  lines: number
}

const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu
const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }

export function stripFrontMatter(src: string): string {
  const m = /^---\r?\n[\s\S]*?\r?\n(---|\.\.\.)[ \t]*(\r?\n|$)/.exec(src)
  return m ? src.slice(m[0].length) : src
}

/** Visible text of Markdown: rendered, tags removed, entities decoded; blocks separated by line breaks. */
export function visibleText(src: string): string {
  const html = md.render(stripFrontMatter(src))
  return html
    .replace(/<br\s*\/?>/g, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, e: string) => {
      if (e[0] === '#') return String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1)))
      return ENTITIES[e.toLowerCase()] ?? all
    })
}

export function countWords(text: string): number {
  const cjk = text.match(CJK)?.length ?? 0
  // CJK punctuation and full-width forms separate like spaces
  const rest = text.replace(CJK, ' ').replace(/[　-〿＀-･]/g, ' ').split(/\s+/).filter(Boolean).length
  return cjk + rest
}

export function countMarkdown(src: string): Counts {
  const text = visibleText(src)
  const body = src.replace(/\r?\n$/, '')
  return {
    words: countWords(text),
    chars: [...text.replace(/\r?\n/g, '')].length,
    lines: body === '' ? 0 : body.split(/\r?\n/).length,
  }
}

/** Minutes for `words` at `wpm` (0 = automatic: 240). */
export function readingMinutes(words: number, wpm: number): number {
  return words / (wpm > 0 ? wpm : 240)
}

export function formatMinutes(min: number): string {
  if (min > 0 && min < 1) return t('renderer.footer.underOneMinute')
  return plural('renderer.footer.minutes', Math.round(min))
}
