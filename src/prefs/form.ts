// What the preferences window shows: areas, groups, controls. Texts come from src/i18n (prefs.*),
// so the tree is built on use (areas()), never at module load.
// `path` is "section.key" in Prefs; `external` controls write keys owned by other parts of the app
// (theme, sidebar, startup, recent files) through the main process.

import { t } from '../i18n'
import { modWord } from '../platform'
import type enPrefs from '../i18n/en/prefs'

export type Option = [value: string | number, label: string]

interface Base {
  label: string
  hint?: string
  /** the feature behind it is not built yet: stored, but without effect */
  inactive?: boolean
  /** takes effect only in newly opened windows */
  reload?: boolean
}

export type Control =
  | (Base & { kind: 'bool'; path: string })
  | (Base & { kind: 'select'; path: string; options: Option[] })
  | (Base & { kind: 'number'; path: string; min: number; max: number; step?: number; unit?: string; zero?: string })
  | (Base & { kind: 'text'; path: string; placeholder?: string })
  | (Base & { kind: 'external'; key: ExternalKey; type: 'bool' | 'select' | 'text' | 'folder'; options?: Option[] })
  | (Base & { kind: 'button'; action: Action })

export type ExternalKey =
  | 'theme.light' | 'theme.dark'
  | 'startup.mode' | 'startup.folder' | 'recordRecent'
  | 'sidebar.filter.showHidden' | 'sidebar.filter.glob' | 'sidebar.outlineFlat'
  | 'conf.autoHideMenuBar'

export type Action = 'conf.open' | 'conf.reset' | 'notices.reset' | 'export.open' | 'themes.folder' | 'recent.clear' | 'image.testUploader' | 'drafts.open'

export interface Group {
  title: string
  controls: Control[]
}

export interface Area {
  id: string
  title: string
  groups: Group[]
}

type PrefsKey = Extract<keyof typeof enPrefs, string>
const p = (k: PrefsKey) => modWord(t(`prefs.${k}`))
/** options whose labels are prefs.<key>.<value> */
const opts = (key: PrefsKey, values: (string | number)[]): Option[] => values.map((v) => [v, p(`${key}.${v}` as PrefsKey)])
/** options shown as their value */
const raw = (values: (string | number)[]): Option[] => values.map((v) => [v, String(v)])
const yesNo = (path: PrefsKey, more: Partial<Base> = {}): Control => ({ kind: 'bool', path, label: p(path), ...more })
const button = (action: Action): Control => ({ kind: 'button', action, label: p(`action.${action}`) })
const off = { inactive: true }

export function areas(): Area[] {
  return [
    {
      id: 'general',
      title: p('area.general'),
      groups: [
        {
          title: p('group.startup'),
          controls: [
            {
              kind: 'external', key: 'startup.mode', type: 'select', label: p('startup.mode'),
              options: opts('startup.mode', ['new', 'lastFolder', 'lastSession', 'folder']),
            },
            { kind: 'external', key: 'startup.folder', type: 'folder', label: p('startup.folder') },
            yesNo('general.quitOnLastClose', { ...off, hint: p('general.quitOnLastClose.hint') }),
          ],
        },
        {
          title: p('group.saving'),
          controls: [
            yesNo('general.autoSave', { hint: p('general.autoSave.hint') }),
            yesNo('general.recoverDrafts'),
            button('drafts.open'),
          ],
        },
        {
          title: p('group.recent'),
          controls: [
            { kind: 'external', key: 'recordRecent', type: 'bool', label: p('recordRecent') },
            button('recent.clear'),
          ],
        },
        {
          title: p('group.language'),
          controls: [
            {
              // language names stay the same in every UI language
              kind: 'select', path: 'general.language', label: p('general.language'),
              options: [['en', 'English'], ['de', 'Deutsch']],
              hint: p('general.language.hint'),
            },
          ],
        },
        {
          title: p('group.advanced'),
          controls: [
            button('notices.reset'),
            yesNo('general.debug'),
            button('conf.open'),
            button('conf.reset'),
          ],
        },
      ],
    },
    {
      id: 'files',
      title: p('area.files'),
      groups: [
        {
          title: p('group.newFiles'),
          controls: [
            { kind: 'select', path: 'files.defaultExtension', label: p('files.defaultExtension'), options: raw(['.md', '.markdown', '.mdown', '.txt']) },
            { kind: 'select', path: 'files.lineEnding', label: p('files.lineEnding'), options: [['lf', 'LF (Linux, macOS)'], ['crlf', 'CRLF (Windows)']] },
            yesNo('files.finalNewline', { hint: p('files.finalNewline.hint') }),
          ],
        },
        {
          title: p('group.sidebar'),
          controls: [
            yesNo('files.outlineOnStart'),
            { kind: 'external', key: 'sidebar.outlineFlat', type: 'bool', label: p('sidebar.outlineFlat'), reload: true },
            yesNo('files.saveOnSwitch'),
            { kind: 'external', key: 'sidebar.filter.showHidden', type: 'bool', label: p('sidebar.filter.showHidden'), reload: true },
            { kind: 'external', key: 'sidebar.filter.glob', type: 'text', label: p('sidebar.filter.glob'), reload: true },
          ],
        },
        {
          title: p('group.drop'),
          controls: [
            { kind: 'select', path: 'files.dropFolder', label: p('files.dropFolder'), inactive: true, options: [['open', p('opt.open')], ['link', p('opt.link')]] },
            { kind: 'select', path: 'files.dropMarkdown', label: p('files.dropMarkdown'), inactive: true, options: [['open', p('opt.open')], ['link', p('opt.link')]] },
            { kind: 'select', path: 'files.dropImportable', label: p('files.dropImportable'), inactive: true, options: [['import', p('opt.import')], ['link', p('opt.link')]] },
          ],
        },
      ],
    },
    {
      id: 'appearance',
      title: p('area.appearance'),
      groups: [
        {
          title: p('group.theme'),
          controls: [
            { kind: 'external', key: 'theme.light', type: 'select', label: p('theme.light') },
            { kind: 'external', key: 'theme.dark', type: 'select', label: p('theme.dark') },
            yesNo('appearance.separateDarkTheme'),
            button('themes.folder'),
          ],
        },
        {
          title: p('group.font'),
          controls: [
            { kind: 'number', path: 'appearance.fontSize', label: p('appearance.fontSize'), min: 0, max: 40, unit: 'px', zero: p('appearance.fontSize.zero') },
          ],
        },
        {
          title: p('group.bars'),
          controls: [
            yesNo('appearance.statusBar'),
            yesNo('appearance.alwaysShowWordCount'),
            {
              kind: 'number', path: 'appearance.readingSpeed', label: p('appearance.readingSpeed'), min: 0, max: 1000, step: 10,
              unit: p('appearance.readingSpeed.unit'), zero: p('appearance.readingSpeed.zero'),
            },
            yesNo('appearance.toolbar'),
          ],
        },
        {
          title: p('group.zoom'),
          controls: [yesNo('appearance.wheelZoom')],
        },
        {
          title: p('group.window'),
          controls: [
            {
              kind: 'select', path: 'appearance.windowStyle', label: p('appearance.windowStyle'),
              options: opts('appearance.windowStyle', ['unibody', 'classic']), hint: p('appearance.windowStyle.hint'),
            },
            { kind: 'external', key: 'conf.autoHideMenuBar', type: 'bool', label: p('conf.autoHideMenuBar'), hint: p('conf.autoHideMenuBar.hint') },
          ],
        },
      ],
    },
    {
      id: 'editor',
      title: p('area.editor'),
      groups: [
        {
          title: p('group.writing'),
          controls: [
            yesNo('editor.autoPairBrackets'),
            yesNo('editor.autoPairMarkdown'),
            { kind: 'select', path: 'editor.emojiSuggest', label: p('editor.emojiSuggest'), options: opts('editor.emojiSuggest', ['esc', 'auto']) },
            yesNo('editor.showSourceOnFocus'),
            yesNo('editor.typewriterAlways'),
            { kind: 'select', path: 'editor.indentSize', label: p('editor.indentSize'), options: opts('editor.indentSize', [0, 2, 4]) },
          ],
        },
        {
          title: p('group.copy'),
          controls: [
            yesNo('editor.copyPlainSource'),
            yesNo('editor.copyWholeLine'),
          ],
        },
        {
          title: p('group.codeBlocks'),
          controls: [
            { kind: 'select', path: 'editor.codeIndent', label: p('editor.codeIndent'), options: [[2, '2'], [4, '4'], [8, '8']] },
            yesNo('editor.codeWrap'),
            yesNo('editor.codeShiftTabIndent'),
            yesNo('editor.codeLineNumbers'),
            { kind: 'text', path: 'editor.defaultCodeLanguage', label: p('editor.defaultCodeLanguage') },
            {
              kind: 'select', path: 'editor.defaultCodeLanguageWhen', label: p('editor.defaultCodeLanguageWhen'),
              options: opts('editor.defaultCodeLanguageWhen', ['markdown', 'menu', 'both']),
            },
          ],
        },
        {
          title: p('group.spelling'),
          controls: [
            yesNo('editor.spellCheck'),
            {
              kind: 'select', path: 'editor.spellLanguage', label: p('editor.spellLanguage'),
              options: [['de-DE', t('files.dictionary.de-DE')], ['en-US', t('files.dictionary.en-US')]],
            },
            yesNo('editor.autoCorrect', { hint: p('editor.autoCorrect.hint') }),
          ],
        },
      ],
    },
    {
      id: 'image',
      title: p('area.image'),
      groups: [
        {
          title: p('group.insert'),
          controls: [
            {
              kind: 'select', path: 'image.onInsert', label: p('image.onInsert'),
              options: opts('image.onInsert', ['none', 'folder', 'assets', 'file-assets', 'custom', 'upload']),
              hint: p('image.onInsert.hint'),
            },
            {
              kind: 'text', path: 'image.customFolder', label: p('image.customFolder'), placeholder: p('image.customFolder.placeholder'),
              hint: p('image.customFolder.hint'),
            },
            yesNo('image.applyToLocal'),
            yesNo('image.applyToOnline'),
            yesNo('image.uploadFromYaml', { hint: 'typora-copy-images-to: upload' }),
          ],
        },
        {
          title: p('group.paths'),
          controls: [
            yesNo('image.relativePath'),
            yesNo('image.dotSlash'),
            yesNo('image.escapeUrl', { hint: p('image.escapeUrl.hint') }),
          ],
        },
        {
          title: p('group.upload'),
          controls: [
            {
              kind: 'select', path: 'image.uploader', label: p('image.uploader'),
              options: [['none', p('image.uploader.none')], ['picgo', p('image.uploader.picgo')], ['piclist', 'PicList'], ['upgit', 'Upgit'], ['command', p('image.uploader.command')]],
            },
            { kind: 'text', path: 'image.uploaderPath', label: p('image.uploaderPath'), placeholder: '/usr/bin/picgo' },
            {
              kind: 'text', path: 'image.uploaderCommand', label: p('image.uploaderCommand'), placeholder: p('image.uploaderCommand.placeholder'),
              hint: p('image.uploaderCommand.hint'),
            },
            button('image.testUploader'),
          ],
        },
      ],
    },
    {
      id: 'markdown',
      title: p('area.markdown'),
      groups: [
        {
          title: p('group.extensions'),
          controls: [
            yesNo('markdown.inlineMath'),
            yesNo('markdown.legacyInlineMath'),
            yesNo('markdown.codeMath'),
            yesNo('markdown.subscript'),
            yesNo('markdown.superscript'),
            yesNo('markdown.highlight'),
            yesNo('markdown.diagrams'),
            yesNo('markdown.autoLinks'),
            yesNo('markdown.alerts'),
            yesNo('markdown.strict'),
          ],
        },
        {
          title: p('group.newSyntax'),
          controls: [
            { kind: 'select', path: 'markdown.headingStyle', label: p('markdown.headingStyle'), options: opts('markdown.headingStyle', ['atx', 'setext']) },
            { kind: 'select', path: 'markdown.bullet', label: p('markdown.bullet'), options: raw(['-', '*', '+']) },
            { kind: 'select', path: 'markdown.orderedDelim', label: p('markdown.orderedDelim'), options: [['.', '1.'], [')', '1)']] },
            { kind: 'select', path: 'markdown.fence', label: p('markdown.fence'), options: raw(['```', '~~~']) },
            { kind: 'select', path: 'markdown.imageSyntax', label: p('markdown.imageSyntax'), options: [['markdown', '![](…)'], ['html', '<img>']] },
          ],
        },
        {
          title: p('group.math'),
          controls: [
            { kind: 'select', path: 'markdown.mathNumbering', label: p('markdown.mathNumbering'), options: opts('markdown.mathNumbering', ['none', 'ams', 'all']) },
            yesNo('markdown.physics'),
          ],
        },
        {
          title: p('group.typography'),
          controls: [
            {
              kind: 'select', path: 'markdown.smartQuotes', label: p('markdown.smartQuotes'),
              options: [['off', p('opt.off')], ...opts('markdown.smartQuotes', ['typing', 'display'])],
            },
            {
              kind: 'select', path: 'markdown.smartDashes', label: p('markdown.smartDashes'), hint: p('markdown.smartDashes.hint'),
              options: [['off', p('opt.off')], ...opts('markdown.smartDashes', ['en-em', 'em'])],
            },
            yesNo('markdown.unicodePunctuation'),
            {
              kind: 'select', path: 'markdown.whitespaceWriting', label: p('markdown.whitespaceWriting'),
              options: opts('markdown.whitespaceWriting', ['keep', 'collapse']),
            },
          ],
        },
        {
          title: p('group.outline'),
          controls: [
            { kind: 'number', path: 'markdown.outlineLevel', label: p('markdown.outlineLevel'), min: 0, max: 6, zero: p('markdown.outlineLevel.zero'), inactive: true },
          ],
        },
      ],
    },
    {
      id: 'export',
      title: p('area.export'),
      groups: [
        {
          title: p('group.general'),
          controls: [
            button('export.open'),
            {
              kind: 'select', path: 'export.whitespaceExport', label: p('export.whitespaceExport'), inactive: true,
              options: opts('export.whitespaceExport', ['keep', 'collapse']),
            },
            { kind: 'select', path: 'export.mathHtml', label: p('export.mathHtml'), inactive: true, options: opts('export.mathHtml', ['svg', 'tex']) },
          ],
        },
      ],
    },
  ]
}

/** All controls that store a value under `prefs`, by path. */
export function prefControls(): Extract<Control, { path: string }>[] {
  return areas().flatMap((a) => a.groups.flatMap((g) => g.controls)).filter((c): c is Extract<Control, { path: string }> => 'path' in c)
}
