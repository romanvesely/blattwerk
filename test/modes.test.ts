import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { parse } from '../src/editor/parse'
import { serialize } from '../src/editor/serialize'
import { toSourceOffset, fromSource } from '../src/renderer/modes/source-map'
import { countMarkdown, countWords, readingMinutes, formatMinutes, visibleText } from '../src/renderer/statusbar/count'

const CORPUS = join(__dirname, 'corpus')

function lineCol(src: string, off: number) {
  const before = src.slice(0, off)
  const line = before.split('\n').length - 1
  return { line, ch: off - (before.lastIndexOf('\n') + 1) }
}

describe('Source code mode: positions', () => {
  const files = readdirSync(CORPUS).filter((f) => f.endsWith('.md'))
  for (const f of files) {
    it(`there and back gives the same place: ${f}`, () => {
      const src = readFileSync(join(CORPUS, f), 'utf8')
      const { doc, session } = parse(src)
      const md = serialize(doc, session)
      const wrong: string[] = []
      doc.descendants((n, pos) => {
        if (!n.isTextblock) return true
        // a cell the row does not write (row shorter than the header) has no place of its own in the source
        if (n.type.name.startsWith('table_') && !n.content.size) return false
        for (const k of new Set([0, Math.floor(n.content.size / 2), n.content.size])) {
          const p = pos + 1 + k
          const off = toSourceOffset(doc, p, md)
          const { line, ch } = lineCol(md, off)
          const back = fromSource(doc, session, line, ch)
          if (back !== p) wrong.push(`${n.type.name} ${JSON.stringify(n.textContent.slice(0, 20))}+${k}: ${p} -> ${line}:${ch} -> ${back}`)
        }
        return false
      })
      expect(wrong).toEqual([])
    })
  }

  it('hits the character in the source (paragraph in a quote, list item, code, cell, setext)', () => {
    const src = '# Titel\n\n> erste\n> zweite Zeile\n\n- Punkt\n  weiter\n\n```js\nlet x = 1\n```\n\n| a | bb |\n|---|---|\n| 1 | drei |\n\nSetext\n===\n'
    const { doc, session } = parse(src)
    const at = (needle: string, delta = 0) => {
      let r = -1
      doc.descendants((n, pos) => {
        if (r >= 0) return false
        if (n.isTextblock && n.textContent.includes(needle)) r = pos + 1 + n.textContent.indexOf(needle) + delta
        return r < 0
      })
      return r
    }
    const check = (needle: string, delta: number, srcNeedle: string, srcDelta: number) => {
      const off = toSourceOffset(doc, at(needle, delta), src)
      expect(off).toBe(src.indexOf(srcNeedle) + srcDelta)
    }
    check('zweite', 3, 'zweite', 3)
    check('weiter', 0, 'weiter', 0)
    check('let x', 4, 'let x', 4)
    check('drei', 2, 'drei |', 2)
    check('Setext', 6, 'Setext', 6)
    check('Titel', 2, 'Titel', 2)
    // a fence line maps to the code's first character
    const fence = lineCol(src, src.indexOf('```js'))
    expect(fromSource(doc, session, fence.line, 3)).toBe(at('let x'))
    // an empty line between blocks maps to the next block
    expect(fromSource(doc, session, 1, 0)).toBe(at('erste'))
  })
})

describe('Word count', () => {
  it('counts the expected words (corpus 01: 76 words)', () => {
    expect(countMarkdown(readFileSync(join(CORPUS, '01-basics.md'), 'utf8')).words).toBe(76)
  })
  it('Markdown characters do not count, words with such characters do', () => {
    expect(countMarkdown('**fett** und *kursiv*, `code`.').words).toBe(4)
    expect(visibleText('**fett** und *kursiv*')).toBe('fett und kursiv\n')
  })
  it('every CJK character is a word, punctuation only separates', () => {
    expect(countWords('你好世界')).toBe(4)
    expect(countWords('日本語のテキスト。')).toBe(8)
    expect(countWords('Hallo 世界 Welt')).toBe(4)
    expect(countWords('abc漢字def')).toBe(4)
  })
  it('characters without line breaks, lines of the source, YAML front matter does not count', () => {
    const c = countMarkdown('---\ntitle: x y z\n---\n# Kopf\n\nTwo words\n')
    expect(c.words).toBe(3)
    expect(c.chars).toBe('KopfTwo words'.length)
    expect(c.lines).toBe(6)
    expect(countMarkdown('').lines).toBe(0)
  })
  it('selection: only the selected source', () => {
    // the status bar counts the selection's markdown the same way
    expect(countMarkdown('mit **fett**').words).toBe(2)
  })
  it('Reading time', () => {
    expect(readingMinutes(480, 0)).toBe(2)
    expect(readingMinutes(382, 382)).toBe(1)
    expect(formatMinutes(0.2)).toBe('less than 1 minute')
    expect(formatMinutes(2.4)).toBe('2 minutes')
  })
})
