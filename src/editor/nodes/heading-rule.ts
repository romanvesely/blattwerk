// ATX headings, strict (on: a blank after the `#` run, as in CommonMark) or loose (off:
// `#Title` is a heading too). One block rule for the editor and the export, and the same
// test for the editor's own checks (decorations, headingSync).

import type { StateBlock } from 'markdown-it'
import { prefs } from './options'

/** Opening `#` run of an ATX heading line with the blanks after it (group 1: the run). */
export const atxOpen = (strict = prefs.markdown.strict) => (strict ? /^ {0,3}(#{1,6})(?:[ \t]+|$)/ : /^ {0,3}(#{1,6})(?!#)[ \t]*/)

/** Replaces markdown-it's `heading` rule; `strict` is read on every parse. */
export function atxHeading(strict: () => boolean) {
  return (state: StateBlock, startLine: number, _endLine: number, silent: boolean): boolean => {
    if (state.sCount[startLine] - state.blkIndent >= 4) return false
    const pos = state.bMarks[startLine] + state.tShift[startLine]
    const line = state.src.slice(pos, state.eMarks[startLine])
    const m = atxOpen(strict()).exec(line)
    if (!m) return false
    if (silent) return true
    const level = m[1].length
    state.line = startLine + 1
    // optional closing run: only `#` after the opening, or blanks + `#` at the end
    const content = line.slice(level).replace(/[ \t]+$/, '').replace(/(?:^|[ \t]+)#+$/, '').trim()
    const open = state.push('heading_open', 'h' + level, 1)
    open.markup = m[1]
    open.map = [startLine, state.line]
    const inline = state.push('inline', '', 0)
    inline.content = content
    inline.map = [startLine, state.line]
    inline.children = []
    const close = state.push('heading_close', 'h' + level, -1)
    close.markup = m[1]
    return true
  }
}

/** Rules a heading may interrupt (as markdown-it's own; `ruler.at` drops them otherwise). */
export const HEADING_ALT = ['paragraph', 'reference', 'blockquote']
