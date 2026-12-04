// markdown-it block rules for the editor's own block types. Kept free of editor imports,
// because md.ts loads them before anything else exists.

import type { StateBlock } from 'markdown-it'

/** YAML front matter, only at the very start of the document: `---` … `---` (or `...`). */
export function frontMatterRule(state: StateBlock, startLine: number, endLine: number, silent: boolean): boolean {
  if (startLine !== 0 || state.parentType !== 'root' || state.tShift[0] !== 0) return false
  const line = (l: number) => state.src.slice(state.bMarks[l], state.eMarks[l])
  if (!/^---[ \t]*$/.test(line(0))) return false
  let close = 1
  while (close < endLine && !/^(?:---|\.\.\.)[ \t]*$/.test(line(close))) close++
  if (close >= endLine) return false
  if (silent) return true
  const t = state.push('front_matter', '', 0)
  t.block = true
  t.map = [0, close + 1]
  state.line = close + 1
  return true
}

export const FOOTNOTE_DEF = /^ {0,3}\[\^([^\]\s]+)\]:/

/**
 * One footnote definition with its continuation lines: indented lines, lazy lines right
 * after content, blank lines followed by indented ones.
 */
export function footnoteDefRule(state: StateBlock, startLine: number, endLine: number, silent: boolean): boolean {
  if (state.sCount[startLine] - state.blkIndent >= 4) return false
  const text = (l: number) => state.src.slice(state.bMarks[l] + state.tShift[l], state.eMarks[l])
  if (!FOOTNOTE_DEF.test(text(startLine))) return false
  if (silent) return true
  const terminators = state.md.block.ruler.getRules('paragraph')
  let last = startLine
  for (let l = startLine + 1; l < endLine; l++) {
    if (state.isEmpty(l)) continue
    if (state.sCount[l] - state.blkIndent >= 4) {
      last = l
      continue
    }
    if (l - 1 !== last) break // a blank line ends the definition unless an indented line follows
    if (state.sCount[l] >= 0) {
      const oldParent = state.parentType
      state.parentType = 'paragraph'
      const ends = terminators.some((rule) => rule(state, l, endLine, true))
      state.parentType = oldParent
      if (ends) break
    }
    last = l
  }
  const t = state.push('footnote_def', '', 0)
  t.block = true
  t.map = [startLine, last + 1]
  state.line = last + 1
  return true
}
