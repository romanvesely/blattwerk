// Settings the editor reads while parsing and drawing. They start with the defaults of the
// preferences (DEFAULT_PREFS) and follow the user's preferences through applyPrefs(): the renderer
// calls it at start and on every change, the export in the main process before it renders.

import { DEFAULT_PREFS, type Prefs } from '../../prefs/schema'

export const codeOptions = {
  /** line numbers in code fences (pre gets `.md-fences-with-lineno`) */
  lineNumbers: false,
  /** long lines wrap instead of scrolling */
  lineWrapping: true,
  /** indentation width (tab size and indent unit) */
  indent: 4,
  /** Shift+Tab indents by the mode's rules instead of outdenting */
  shiftTabAuto: false,
  /** fences further down get their editor only when they come near the visible area */
  lazy: true,
}

export const mathOptions = {
  /** `$…$` in text is a formula (off by default) */
  inlineDollar: false,
  /** older, looser `$…$` rule (see dollarClose in math-rule.ts) */
  legacyDollar: false,
  /** `\(…\)` in text is a formula */
  bracket: true,
  /** equation numbers: none (only \tag), ams (numbered environments), all */
  numbering: 'none' as 'none' | 'ams' | 'all',
  /** MathJax package physics */
  physics: false,
}

/** Editor and Markdown preferences as last applied (defaults in tests and before the first apply). */
export const prefs: { editor: Prefs['editor']; markdown: Prefs['markdown'] } = {
  editor: { ...DEFAULT_PREFS.editor },
  markdown: { ...DEFAULT_PREFS.markdown },
}

/** Keys whose change needs the document parsed anew (they change what a block or inline span is). */
const REPARSE: string[] = [
  'markdown.inlineMath', 'markdown.legacyInlineMath', 'markdown.subscript', 'markdown.superscript',
  'markdown.highlight', 'markdown.diagrams', 'markdown.codeMath', 'markdown.autoLinks', 'markdown.alerts',
  'markdown.strict', 'markdown.smartQuotes', 'markdown.smartDashes', 'markdown.mathNumbering', 'markdown.physics',
  'markdown.whitespaceWriting', 'markdown.unicodePunctuation', 'editor.showSourceOnFocus',
  'editor.codeIndent', 'editor.codeWrap', 'editor.codeLineNumbers',
]

const listeners: (() => void)[] = []
/** Called after applyPrefs changed something the drawn document depends on. */
export function onOptionsChanged(cb: () => void) {
  listeners.push(cb)
}

/** Take over the user's preferences. Returns true when the document should be rebuilt. */
export function applyPrefs(p: Pick<Prefs, 'editor' | 'markdown'>): boolean {
  const old = { editor: prefs.editor, markdown: prefs.markdown } as Record<string, Record<string, unknown>>
  prefs.editor = { ...p.editor }
  prefs.markdown = { ...p.markdown }
  const now = prefs as unknown as Record<string, Record<string, unknown>>
  mathOptions.inlineDollar = p.markdown.inlineMath
  mathOptions.numbering = p.markdown.mathNumbering
  codeOptions.lineNumbers = p.editor.codeLineNumbers
  codeOptions.lineWrapping = p.editor.codeWrap
  codeOptions.indent = p.editor.codeIndent
  codeOptions.shiftTabAuto = p.editor.codeShiftTabIndent
  mathOptions.legacyDollar = p.markdown.legacyInlineMath
  mathOptions.physics = p.markdown.physics
  const rebuild = REPARSE.some((k) => {
    const [s, n] = k.split('.')
    return old[s][n] !== now[s][n]
  })
  if (rebuild) for (const l of listeners) l()
  return rebuild
}
