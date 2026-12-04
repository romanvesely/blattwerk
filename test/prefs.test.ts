import { describe, it, expect } from 'vitest'
import type { MenuItemConstructorOptions } from 'electron'
import { mergePrefs, validPref } from '../src/prefs/merge'
import { DEFAULT_PREFS, prefAt, withPref } from '../src/prefs/schema'
import { areas, prefControls } from '../src/prefs/form'
import { applyKeyBindings, normAccelerator, parseJsonc, readConf, DEFAULT_CONF, defaultConfText } from '../src/prefs/conf'
import { menuLabel, setLanguage } from '../src/i18n'
import { matchAccelerator } from '../src/prefs/keys'
import { setPlatform } from '../src/platform'

describe('Merging prefs', () => {
  it('empty or broken: the defaults', () => {
    for (const raw of [undefined, null, 'x', 3, []]) expect(mergePrefs(raw)).toEqual(DEFAULT_PREFS)
    const d = mergePrefs({})
    expect(d.markdown.inlineMath).toBe(false)
    expect(d.markdown.highlight).toBe(false)
    expect(d.markdown.superscript).toBe(false)
    expect(d.markdown.subscript).toBe(false)
    expect(d.editor.autoPairBrackets).toBe(true)
    expect(d.editor.autoPairMarkdown).toBe(false)
    expect(d.markdown.diagrams).toBe(true)
    expect(d.appearance.statusBar).toBe(true)
  })
  it('takes valid values, drops wrong types, unknown keys and values outside the choices', () => {
    const p = mergePrefs({
      markdown: { inlineMath: true, bullet: '*', fence: 'xxx', strict: 'ja', unbekannt: 1 },
      appearance: { fontSize: 18, readingSpeed: Number.NaN },
      editor: { indentSize: 4, codeIndent: 3 },
      unknownKey: { a: 1 },
      hiddenNotices: ['focus', 7],
    })
    expect(p.markdown.inlineMath).toBe(true)
    expect(p.markdown.bullet).toBe('*')
    expect(p.markdown.fence).toBe('```')
    expect(p.markdown.strict).toBe(true)
    expect('unbekannt' in p.markdown).toBe(false)
    expect('unknownKey' in p).toBe(false)
    expect(p.appearance.fontSize).toBe(18)
    expect(p.appearance.readingSpeed).toBe(0)
    expect(p.editor.indentSize).toBe(4)
    expect(p.editor.codeIndent).toBe(4)
    expect(p.hiddenNotices).toEqual(['focus'])
  })
  it('changes only the one value', () => {
    const p = withPref(DEFAULT_PREFS, 'editor.codeWrap', false)
    expect(p.editor.codeWrap).toBe(false)
    expect(DEFAULT_PREFS.editor.codeWrap).toBe(true)
    expect(prefAt(p, 'editor.codeWrap')).toBe(false)
    expect(p.markdown).toBe(DEFAULT_PREFS.markdown)
    expect(() => withPref(DEFAULT_PREFS, 'editor.gibtsnicht', 1)).toThrow()
    expect(validPref('markdown.bullet', '+')).toBe(true)
    expect(validPref('markdown.bullet', '#')).toBe(false)
  })
  it('every control has a key with a default, every default a control', () => {
    const paths = prefControls().map((c) => c.path)
    for (const p of paths) expect(prefAt(DEFAULT_PREFS, p), p).not.toBeUndefined()
    const all = Object.entries(DEFAULT_PREFS).flatMap(([s, v]) => (Array.isArray(v) ? [] : Object.keys(v).map((k) => `${s}.${k}`)))
    expect(all.filter((p) => !paths.includes(p))).toEqual([])
    for (const c of prefControls()) if (c.kind === 'select') expect(c.options.some(([v]) => v === prefAt(DEFAULT_PREFS, c.path)), c.path).toBe(true)
    expect(areas().map((a) => a.title)).toEqual(['General', 'Files', 'Appearance', 'Editor', 'Image', 'Markdown', 'Export'])
  })
  it('every text of the form exists in English and German', () => {
    const texts = () =>
      areas().flatMap((a) => [
        a.title,
        ...a.groups.flatMap((g) => [
          g.title,
          ...g.controls.flatMap((c) => [c.label, c.hint ?? '', ...('options' in c && c.options ? c.options.map((o) => o[1]) : []), ...('zero' in c && c.zero ? [c.zero] : [])]),
        ]),
      ])
    const en = texts()
    expect(en.filter((x) => x.startsWith('prefs.') || x.startsWith('files.'))).toEqual([])
    setLanguage('de')
    try {
      const de = texts()
      expect(de.length).toBe(en.length)
      expect(areas()[0].title).toBe('Allgemein')
      // only the language names stay the same in both languages
      expect(areas()[0].groups.find((g) => g.title === 'Sprache')!.controls[0]).toMatchObject({ options: [['en', 'English'], ['de', 'Deutsch']] })
    } finally {
      setLanguage('en')
    }
    expect(validPref('general.language', 'de')).toBe(true)
    expect(validPref('general.language', 'system')).toBe(false)
  })
  it('texts name the Cmd key on macOS', () => {
    const labels = () => prefControls().map((c) => c.label)
    try {
      setPlatform('linux')
      expect(labels()).toEqual(expect.arrayContaining(['Zoom with Ctrl and the mouse wheel', 'Ctrl+C copies only the Markdown source']))
      setPlatform('darwin')
      expect(labels()).toEqual(expect.arrayContaining(['Zoom with Cmd and the mouse wheel', 'Cmd+C copies only the Markdown source']))
      expect(labels().filter((l) => /Ctrl/.test(l))).toEqual([])
      setLanguage('de')
      expect(labels()).toEqual(expect.arrayContaining(['Mit Cmd und Mausrad zoomen', 'Cmd+C kopiert nur den Markdown-Quelltext']))
    } finally {
      setLanguage('en')
      setPlatform(null)
    }
  })
})

describe('conf.user.json', () => {
  it('reads JSON with comments and a trailing comma, also the template', () => {
    expect(parseJsonc('// a\n{ "a": "x // kein Kommentar", /* b */ "b": [1, 2,], }')).toEqual({ a: 'x // kein Kommentar', b: [1, 2] })
    expect(readConf(defaultConfText())).toEqual({ conf: DEFAULT_CONF, error: null })
    expect(DEFAULT_CONF.searchService[1][1]).toBe('https://en.wikipedia.org/w/index.php?search=%s')
  })
  it('German template: German comments, German Wikipedia, same values', () => {
    setLanguage('de')
    try {
      expect(defaultConfText()).toContain('// Erweiterte Einstellungen für blattwerk.')
      expect(readConf(defaultConfText())).toEqual({ conf: DEFAULT_CONF, error: null })
      expect(DEFAULT_CONF.searchService[1][1]).toBe('https://de.wikipedia.org/w/index.php?search=%s')
    } finally {
      setLanguage('en')
    }
  })
  it('wrong entries fall back to defaults, the error is reported', () => {
    const r = readConf('{ "autoHideMenuBar": "ja", "flags": [["disable-gpu"], [1]], "keyBinding": { "Fett": "Ctrl+Alt+B", "x": 3 }, "autoSaveTimer": -1 }')
    expect(r.conf.autoHideMenuBar).toBe(false)
    expect(r.conf.flags).toEqual([['disable-gpu']])
    expect(r.conf.keyBinding).toEqual({ Fett: 'Ctrl+Alt+B' })
    expect(r.conf.autoSaveTimer).toBe(3)
    expect(readConf('{ kaputt').error).not.toBeNull()
  })
})

describe('keyBinding', () => {
  const template = (): MenuItemConstructorOptions[] => [
    {
      label: '&File',
      submenu: [
        { label: 'Save', accelerator: 'CmdOrCtrl+S' },
        { label: 'Open…', accelerator: 'CmdOrCtrl+O' },
        { label: 'Export', submenu: [{ label: 'PDF' }] },
      ],
    },
    { label: 'F&ormat', submenu: [{ label: 'Bold', accelerator: 'CmdOrCtrl+B', registerAccelerator: false }, { label: 'Save' }] },
  ]
  it('sets shortcuts by menu label, without "…" and case-insensitive, with a menu path', () => {
    const t = template()
    const unknown = applyKeyBindings(t, { 'open': 'Ctrl+Shift+O', 'File>Export>PDF': 'Alt+P', Bold: 'Cmd+Alt+B', 'Does not exist': 'F2' })
    const fileMenu = t[0].submenu as MenuItemConstructorOptions[]
    expect(fileMenu[1].accelerator).toBe('Ctrl+Shift+O')
    expect((fileMenu[2].submenu as MenuItemConstructorOptions[])[0].accelerator).toBe('Alt+P')
    const bold = (t[1].submenu as MenuItemConstructorOptions[])[0]
    expect(bold.accelerator).toBe('CmdOrCtrl+Alt+B')
    expect(bold.registerAccelerator).toBe(true) // the menu now owns it
    expect(unknown).toEqual(['does not exist'])
  })
  it('a menu path hits only the one item, an empty shortcut removes it', () => {
    const t = template()
    applyKeyBindings(t, { 'Format>Save': 'F5', 'File>Save': '' })
    expect((t[0].submenu as MenuItemConstructorOptions[])[0].accelerator).toBeUndefined()
    expect((t[1].submenu as MenuItemConstructorOptions[])[1].accelerator).toBe('F5')
  })
  it('a German menu is bound by its English path', () => {
    setLanguage('de')
    try {
      const file = { ...menuLabel('menu.file'), submenu: [{ ...menuLabel('menu.file.save'), accelerator: 'CmdOrCtrl+S' }] }
      expect(file.label).toBe('&Datei')
      const unknown = applyKeyBindings([file], { 'File>Save': 'Ctrl+Alt+S', 'Datei>Speichern': 'F6' })
      expect(file.submenu[0].accelerator).toBe('Ctrl+Alt+S')
      expect(unknown).toEqual(['datei>speichern'])
    } finally {
      setLanguage('en')
    }
  })
  it('ways to write shortcuts', () => {
    expect(normAccelerator('cmd + shift + k')).toBe('CmdOrCtrl+shift+k')
    expect(normAccelerator('Control+Option+X')).toBe('Ctrl+Alt+X')
  })
  it('key press against shortcut', () => {
    const k = (key: string, code: string, m: Partial<Record<'control' | 'shift' | 'alt' | 'meta', boolean>> = {}) => ({
      key, code, control: false, shift: false, alt: false, meta: false, ...m,
    })
    const match = (acc: string, input: ReturnType<typeof k>) => matchAccelerator(acc, input, 'linux')
    expect(match('CmdOrCtrl+/', k('/', 'Slash', { control: true }))).toBe(true)
    expect(match('CmdOrCtrl+/', k('/', 'Slash'))).toBe(false)
    expect(match('CmdOrCtrl+Shift+=', k('+', 'Equal', { control: true, shift: true }))).toBe(true)
    expect(match('CmdOrCtrl+Shift+-', k('_', 'Minus', { control: true, shift: true }))).toBe(true)
    expect(match('F8', k('F8', 'F8'))).toBe(true)
    expect(match('Ctrl+Alt+F', k('f', 'KeyF', { control: true, alt: true }))).toBe(true)
    expect(match('CmdOrCtrl+,', k(',', 'Comma', { control: true }))).toBe(true)
    expect(match('CmdOrCtrl+S', k('s', 'KeyS', { control: true, shift: true }))).toBe(false)
    // macOS: CmdOrCtrl is the Command key, Ctrl stays Control
    expect(matchAccelerator('CmdOrCtrl+/', k('/', 'Slash', { meta: true }), 'darwin')).toBe(true)
    expect(matchAccelerator('CmdOrCtrl+/', k('/', 'Slash', { control: true }), 'darwin')).toBe(false)
    expect(matchAccelerator('Ctrl+Alt+F', k('f', 'KeyF', { control: true, alt: true }), 'darwin')).toBe(true)
    expect(matchAccelerator('CmdOrCtrl+S', k('s', 'KeyS', { control: true }), 'win32')).toBe(true)
  })
})
