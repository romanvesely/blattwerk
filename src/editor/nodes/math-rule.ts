// Block rule for `$$ … $$` (own lines, or both on one line) in the editor's markdown-it.
// Pure: also loaded where there is no DOM (parser tests).

import type MarkdownIt from 'markdown-it'
import type { StateBlock } from 'markdown-it'

const blank = (c: string | undefined) => c === undefined || /\s/.test(c)

/**
 * Inline `$…$` starting at `start` (a `$`): index of the closing `$`, or -1.
 * Strict (default, Pandoc's limits): no blank after the opening `$`, none before the closing one,
 * no digit right after it. Legacy (looser, own rule): any non-empty content up to the next
 * unescaped `$`, no limits on blanks and digits around the dollars.
 */
export function dollarClose(src: string, start: number, max: number, legacy: boolean): number {
  if (src[start] !== '$' || src[start + 1] === '$' || start + 1 >= max) return -1
  if (!legacy && blank(src[start + 1])) return -1
  let i = start + 1
  for (; i < max; i++) {
    if (src[i] === '\\') i++
    else if (src[i] === '$') break
  }
  if (i >= max) return -1
  if (legacy) return src.slice(start + 1, i).trim() ? i : -1
  if (blank(src[i - 1]) || /\d/.test(src[i + 1] ?? '')) return -1
  return i
}

function mathBlock(state: StateBlock, startLine: number, endLine: number, silent: boolean) {
  const lineText = (l: number) => state.src.slice(state.bMarks[l] + state.tShift[l], state.eMarks[l])
  if (state.sCount[startLine] - state.blkIndent >= 4) return false
  const first = lineText(startLine)
  if (!first.startsWith('$$')) return false
  const rest = first.slice(2)
  let content: string
  let last = startLine
  const one = /^(.*?)\$\$[ \t]*$/.exec(rest)
  if (one && rest.trim() !== '') content = one[1]
  else {
    if (rest.trim() !== '') return false
    let l = startLine + 1
    const lines: string[] = []
    for (; l < endLine; l++) {
      const t = lineText(l)
      if (/^\$\$[ \t]*$/.test(t)) break
      if (state.sCount[l] < state.blkIndent && t !== '') return false
      lines.push(state.src.slice(state.bMarks[l] + Math.min(state.tShift[l], state.blkIndent), state.eMarks[l]))
    }
    if (l >= endLine) return false
    content = lines.join('\n')
    last = l
  }
  if (silent) return true
  const t = state.push('math_block', 'div', 0)
  t.block = true
  t.content = content
  t.map = [startLine, last + 1]
  t.markup = '$$'
  state.line = last + 1
  return true
}

export const mathPlugin = (md: InstanceType<typeof MarkdownIt>) => {
  md.block.ruler.before('fence', 'math_block', mathBlock, { alt: ['paragraph', 'reference', 'blockquote', 'list'] })
}
