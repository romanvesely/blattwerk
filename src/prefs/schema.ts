// Preferences: key `prefs` in settings.json in the settings folder (main/app-dirs.ts).
// Shared by the main process (src/main/prefs.ts), the preload bridge and the preferences window.
// Other parts of the app read values through getPrefs() (main) or window.blattwerk.prefs (renderer).

export interface Prefs {
  general: {
    /** UI language (src/i18n); takes effect after a restart. A stored 'system' counts as 'en'. */
    language: 'en' | 'de'
    /** save automatically */
    autoSave: boolean
    /** keep drafts of unsaved files for recovery */
    recoverDrafts: boolean
    /** quit when the last window closes */
    quitOnLastClose: boolean
    /** developer extras: renderer console in the terminal */
    debug: boolean
  }
  files: {
    /** extension for new files without a name */
    defaultExtension: string
    /** line ending for new files */
    lineEnding: 'lf' | 'crlf'
    /** end the file with a line break when saving */
    finalNewline: boolean
    /** save changed files without asking when another file is opened from the sidebar */
    saveOnSwitch: boolean
    /** open the outline when a window opens */
    outlineOnStart: boolean
    /** what happens when a folder, a markdown file or an importable file is dropped */
    dropFolder: 'open' | 'link'
    dropMarkdown: 'open' | 'link'
    dropImportable: 'import' | 'link'
  }
  appearance: {
    /** dark mode uses its own theme; off: the light theme is used in both modes */
    separateDarkTheme: boolean
    /** 0 = theme size, else px */
    fontSize: number
    /** status bar at the bottom */
    statusBar: boolean
    /** word count stays visible even when the status bar is hidden */
    alwaysShowWordCount: boolean
    /** floating toolbar */
    toolbar: boolean
    /** Ctrl + mouse wheel zooms */
    wheelZoom: boolean
    /** words per minute; 0 = automatic */
    readingSpeed: number
    /** unibody: no system frame, a slim title bar in the window; classic: system frame and menu bar.
        Takes effect after a restart */
    windowStyle: 'unibody' | 'classic'
  }
  editor: {
    /** close brackets and quotes when typing the opening one */
    autoPairBrackets: boolean
    /** close `*`, `_`, `~` and similar Markdown pairs */
    autoPairMarkdown: boolean
    /** emoji suggestions: only after Esc, or while typing */
    emojiSuggest: 'esc' | 'auto'
    /** headings and other simple blocks show their source while the cursor is inside */
    showSourceOnFocus: boolean
    /** Ctrl+C copies the Markdown source as plain text only */
    copyPlainSource: boolean
    /** copy/cut without selection takes the whole line */
    copyWholeLine: boolean
    /** typewriter mode: keep the cursor centred also when moving without typing */
    typewriterAlways: boolean
    /** indentation for lists and quotes written by the editor: 0 = marker width */
    indentSize: 0 | 2 | 4
    /** code blocks: indentation width, wrap, Shift+Tab auto-indent */
    codeIndent: 2 | 4 | 8
    codeWrap: boolean
    codeShiftTabIndent: boolean
    /** line numbers in code blocks */
    codeLineNumbers: boolean
    /** default language for new code blocks: '' none, 'last' last used, else a language */
    defaultCodeLanguage: string
    defaultCodeLanguageWhen: 'markdown' | 'menu' | 'both'
    /** spell checking and auto correction */
    spellCheck: boolean
    autoCorrect: boolean
    /** dictionary for spell checking */
    spellLanguage: 'de-DE' | 'en-US'
  }
  image: {
    /** what happens with an inserted image */
    onInsert: 'none' | 'folder' | 'assets' | 'file-assets' | 'custom' | 'upload'
    /** target for 'custom' (relative to the document or absolute; ${filename} = file name) */
    customFolder: string
    /** apply the rule to local / online images */
    applyToLocal: boolean
    applyToOnline: boolean
    /** upload according to YAML `typora-copy-images-to: upload` */
    uploadFromYaml: boolean
    /** relative paths when possible, with leading ./, URL-escaped */
    relativePath: boolean
    dotSlash: boolean
    escapeUrl: boolean
    /** upload service */
    uploader: 'none' | 'picgo' | 'piclist' | 'upgit' | 'command'
    uploaderPath: string
    uploaderCommand: string
  }
  markdown: {
    /** syntax extensions */
    inlineMath: boolean
    legacyInlineMath: boolean
    subscript: boolean
    superscript: boolean
    highlight: boolean
    diagrams: boolean
    codeMath: boolean
    autoLinks: boolean
    alerts: boolean
    /** closer to the GFM rules; off reads `#Title` as a heading */
    strict: boolean
    /** styles for text the editor writes */
    headingStyle: 'atx' | 'setext'
    bullet: '-' | '*' | '+'
    orderedDelim: '.' | ')'
    fence: '```' | '~~~'
    /** math numbering, physics package */
    mathNumbering: 'none' | 'ams' | 'all'
    physics: boolean
    /** smart quotes and dashes */
    smartQuotes: 'off' | 'typing' | 'display'
    smartDashes: 'off' | 'en-em' | 'em'
    unicodePunctuation: boolean
    /** whitespace and single line breaks while writing */
    whitespaceWriting: 'keep' | 'collapse'
    /** image syntax for inserted images */
    imageSyntax: 'markdown' | 'html'
    /** heading levels shown in the outline, 0 = all */
    outlineLevel: number
  }
  export: {
    /** whitespace and single line breaks in export and print */
    whitespaceExport: 'keep' | 'collapse'
    /** math in HTML without styles and in copied HTML: rendered SVG or TeX source */
    mathHtml: 'svg' | 'tex'
  }
  /** dialogs the user asked not to show again */
  hiddenNotices: string[]
}

export const DEFAULT_PREFS: Prefs = {
  general: { language: 'en', autoSave: false, recoverDrafts: true, quitOnLastClose: true, debug: false },
  files: {
    defaultExtension: '.md', lineEnding: 'lf', finalNewline: false, saveOnSwitch: false, outlineOnStart: false,
    dropFolder: 'open', dropMarkdown: 'open', dropImportable: 'import',
  },
  appearance: {
    separateDarkTheme: true, fontSize: 0, statusBar: true, alwaysShowWordCount: false, toolbar: false,
    wheelZoom: false, readingSpeed: 0, windowStyle: 'unibody',
  },
  editor: {
    autoPairBrackets: true, autoPairMarkdown: false, emojiSuggest: 'esc', showSourceOnFocus: false,
    copyPlainSource: false, copyWholeLine: false, typewriterAlways: false, indentSize: 0,
    codeIndent: 4, codeWrap: true, codeShiftTabIndent: false, codeLineNumbers: false,
    defaultCodeLanguage: '', defaultCodeLanguageWhen: 'both', spellCheck: false, autoCorrect: false,
    spellLanguage: 'en-US',
  },
  image: {
    onInsert: 'none', customFolder: './images', applyToLocal: false, applyToOnline: false, uploadFromYaml: false,
    relativePath: true, dotSlash: false, escapeUrl: true, uploader: 'none', uploaderPath: '', uploaderCommand: '',
  },
  markdown: {
    inlineMath: false, legacyInlineMath: false, subscript: false, superscript: false, highlight: false,
    diagrams: true, codeMath: true, autoLinks: true, alerts: true, strict: true,
    headingStyle: 'atx', bullet: '-', orderedDelim: '.', fence: '```',
    mathNumbering: 'none', physics: false,
    smartQuotes: 'off', smartDashes: 'off', unicodePunctuation: false,
    whitespaceWriting: 'keep', imageSyntax: 'markdown', outlineLevel: 0,
  },
  export: { whitespaceExport: 'collapse', mathHtml: 'svg' },
  hiddenNotices: [],
}

export type Section = Exclude<keyof Prefs, 'hiddenNotices'>
/** "section.key" */
export type PrefPath = { [S in Section]: `${S}.${Extract<keyof Prefs[S], string>}` }[Section]

/** Value at "section.key". */
export function prefAt(p: Prefs, path: string): unknown {
  const [s, k] = path.split('.')
  return (p as unknown as Record<string, Record<string, unknown>>)[s]?.[k]
}

/** Copy of `p` with "section.key" set to `value`. */
export function withPref(p: Prefs, path: string, value: unknown): Prefs {
  const [s, k] = path.split('.')
  const sec = (p as unknown as Record<string, Record<string, unknown>>)[s]
  if (!sec || !(k in sec)) throw new Error('unknown preference: ' + path)
  return { ...p, [s]: { ...sec, [k]: value } }
}
