// Behaviour that differs between Linux, macOS and Windows, checked for all three without running there.
import { describe, it, expect, afterEach } from 'vitest'
import type { MenuItemConstructorOptions } from 'electron'
import { mkdtempSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { appDirs, type System } from '../src/main/app-dirs'
import { ISSUES, WEBSITE, menuTemplate, type MenuParts } from '../src/main/menu-layout'
import { quitWhenAllClosed, windowTitle } from '../src/main/desktop'
import { FileActions, homeTrashDir } from '../src/main/files/actions'
import { parseCli } from '../src/main/document/cli'
import { addRecent } from '../src/main/files/settings'
import { matchAccelerator } from '../src/prefs/keys'
import { applyKeyBindings } from '../src/prefs/conf'
import { baseName, cmMod, dirName, isAbsolutePath, isInside, modKey, relativeTo, setPlatform, shortHome, shortcutText } from '../src/platform'

const sys = (platform: NodeJS.Platform, env: Record<string, string> = {}, home = '/home/a'): System => ({
  platform,
  env,
  home,
  userData: () => ({ darwin: '/Users/a/Library/Application Support/blattwerk', win32: 'C:\\Users\\a\\AppData\\Roaming\\blattwerk' })[platform as 'darwin' | 'win32'] ?? 'unused',
})

describe('settings and cache folders', () => {
  it('Linux: XDG folders, with and without the variables', () => {
    expect(appDirs(sys('linux'))).toEqual({ config: '/home/a/.config/blattwerk', cache: '/home/a/.cache/blattwerk' })
    expect(appDirs(sys('linux', { XDG_CONFIG_HOME: '/x/conf', XDG_CACHE_HOME: '/x/cache' }))).toEqual({ config: '/x/conf/blattwerk', cache: '/x/cache/blattwerk' })
  })
  it('macOS: the application folder and Library/Caches', () => {
    expect(appDirs(sys('darwin', { XDG_CONFIG_HOME: '/ignored' }, '/Users/a'))).toEqual({
      config: '/Users/a/Library/Application Support/blattwerk',
      cache: '/Users/a/Library/Caches/blattwerk',
    })
  })
  it('Windows: the application folder and LOCALAPPDATA', () => {
    expect(appDirs(sys('win32', { LOCALAPPDATA: 'C:\\Users\\a\\AppData\\Local' }, 'C:\\Users\\a'))).toEqual({
      config: 'C:\\Users\\a\\AppData\\Roaming\\blattwerk',
      cache: 'C:\\Users\\a\\AppData\\Local\\blattwerk\\Cache',
    })
    expect(appDirs(sys('win32', {}, 'C:\\Users\\a')).cache).toBe('C:\\Users\\a\\AppData\\Local\\blattwerk\\Cache')
  })
  it('BLATTWERK_CONFIG_DIR wins on every system', () => {
    for (const p of ['linux', 'darwin', 'win32'] as const) expect(appDirs(sys(p, { BLATTWERK_CONFIG_DIR: '/t/cfg' })).config).toBe('/t/cfg')
  })
})

describe('trash', () => {
  it('the freedesktop trash only outside macOS and Windows', () => {
    expect(homeTrashDir('linux', {}, '/home/a')).toBe('/home/a/.local/share/Trash')
    expect(homeTrashDir('linux', { XDG_DATA_HOME: '/d' }, '/home/a')).toBe('/d/Trash')
    expect(homeTrashDir('darwin', {}, '/Users/a')).toBeNull()
    expect(homeTrashDir('win32', {}, 'C:\\Users\\a')).toBeNull()
  })
  it('without a trash folder, deleting offers no undo', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'bw-trash-'))
    try {
      const file = join(dir, 'a.md')
      writeFileSync(file, 'x')
      const actions = new FileActions({ trash: async (p) => rmSync(p), trashDir: () => null }, 'darwin')
      await actions.run({ kind: 'rename', path: file, name: 'b.md' })
      expect(actions.undoLabel).not.toBeNull()
      const r = await actions.run({ kind: 'trash', path: join(dir, 'b.md') })
      expect(r).toMatchObject({ ok: true, undoLabel: null })
      expect(existsSync(join(dir, 'b.md'))).toBe(false)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
  it('Windows refuses names with backslashes or colons', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'bw-names-'))
    try {
      const actions = new FileActions({ trash: async () => {}, trashDir: () => null }, 'win32')
      expect(await actions.run({ kind: 'newFile', dir, name: 'a\\b.md' })).toMatchObject({ ok: false })
      expect(await actions.run({ kind: 'newFile', dir, name: 'a:b.md' })).toMatchObject({ ok: false })
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('menu bar', () => {
  const opened: string[] = []
  let abouts = 0
  const parts: MenuParts = {
    appName: 'blattwerk',
    file: [{ label: 'New', labelEn: 'New' } as MenuItemConstructorOptions, { label: 'Close', role: 'close' }],
    edit: [],
    paragraph: [],
    format: [],
    themes: [],
    view: [],
    about: () => abouts++,
    openUrl: (u) => opened.push(u),
  }
  const labels = (t: MenuItemConstructorOptions[]) => t.map((m) => (m as { labelEn?: string }).labelEn ?? m.label)
  const sub = (m: MenuItemConstructorOptions) => m.submenu as MenuItemConstructorOptions[]
  const roles = (m: MenuItemConstructorOptions) => sub(m).map((i) => i.role).filter(Boolean)

  it('Linux and Windows: Quit at the end of File, no application or Window menu', () => {
    for (const p of ['linux', 'win32'] as const) {
      const t = menuTemplate(p, parts)
      expect(labels(t)).toEqual(['&File', '&Edit', '&Paragraph', 'F&ormat', '&Themes', '&View', '&Help'])
      expect(sub(t[0]).at(-1)).toMatchObject({ role: 'quit', accelerator: 'CmdOrCtrl+Q' })
    }
  })
  it('macOS: application menu with roles, Window menu, Quit not under File', () => {
    const t = menuTemplate('darwin', parts)
    expect(labels(t)).toEqual(['blattwerk', '&File', '&Edit', '&Paragraph', 'F&ormat', '&Themes', '&View', '&Window', '&Help'])
    expect(roles(t[0])).toEqual(['about', 'services', 'hide', 'hideOthers', 'unhide', 'quit'])
    expect(roles(t[1])).not.toContain('quit')
    expect(t.find((m) => m.role === 'windowMenu')).toBeTruthy()
    expect(t.at(-1)!.role).toBe('help')
  })
  it('Help: website and issues on every system, About there only on Linux and Windows', () => {
    for (const p of ['linux', 'darwin', 'win32'] as const) {
      const help = sub(menuTemplate(p, parts).at(-1)!)
      const mac = p === 'darwin'
      expect(labels(help)).toEqual(['Website', 'Report an Issue', ...(mac ? [] : [undefined, 'About blattwerk'])])
      opened.length = 0
      abouts = 0
      for (const i of help) (i.click as (() => void) | undefined)?.()
      expect(opened).toEqual([WEBSITE, ISSUES])
      expect(abouts).toBe(mac ? 0 : 1)
    }
    // macOS: About only once, in the application menu
    const mac = menuTemplate('darwin', parts)
    expect(mac.flatMap((m) => labels(sub(m) ?? [])).filter((l) => /^About/.test(String(l)))).toEqual(['About blattwerk'])
    expect(WEBSITE).toBe('https://github.com/romanvesely/blattwerk')
  })
  it('own key bindings reach the macOS application menu', () => {
    const t = menuTemplate('darwin', parts)
    expect(applyKeyBindings(t, { 'Quit blattwerk': 'Cmd+Alt+Q' })).toEqual([])
    // conf.user.json writes Cmd as CmdOrCtrl, which is the Command key on macOS
    expect(sub(t[0]).at(-1)!.accelerator).toBe('CmdOrCtrl+Alt+Q')
    expect(matchAccelerator(String(sub(t[0]).at(-1)!.accelerator), { key: 'q', code: 'KeyQ', control: false, meta: true, shift: false, alt: true }, 'darwin')).toBe(true)
  })
})

describe('keys', () => {
  afterEach(() => setPlatform(null))
  const k = (over: Partial<{ control: boolean; meta: boolean; shift: boolean; alt: boolean }>) => ({ key: 's', code: 'KeyS', control: false, meta: false, shift: false, alt: false, ...over })
  it('CmdOrCtrl is Command on macOS, Ctrl elsewhere', () => {
    expect(matchAccelerator('CmdOrCtrl+S', k({ meta: true }), 'darwin')).toBe(true)
    expect(matchAccelerator('CmdOrCtrl+S', k({ control: true }), 'darwin')).toBe(false)
    expect(matchAccelerator('CmdOrCtrl+S', k({ control: true }), 'win32')).toBe(true)
    expect(matchAccelerator('CmdOrCtrl+S', k({ meta: true }), 'linux')).toBe(false)
    expect(matchAccelerator('Ctrl+S', k({ control: true }), 'darwin')).toBe(true)
  })
  it('the modifier in the page and in code blocks', () => {
    const cmd = { ctrlKey: false, metaKey: true }
    const ctrl = { ctrlKey: true, metaKey: false }
    expect([modKey(cmd, 'darwin'), modKey(ctrl, 'darwin')]).toEqual([true, false])
    expect([modKey(cmd, 'linux'), modKey(ctrl, 'win32')]).toEqual([false, true])
    expect([cmMod('darwin'), cmMod('linux'), cmMod('win32')]).toEqual(['Cmd', 'Ctrl', 'Ctrl'])
    setPlatform('darwin')
    expect(modKey(cmd)).toBe(true)
  })
  it('shortcuts in tooltips', () => {
    expect(shortcutText('Bold (Ctrl+B)', 'darwin')).toBe('Bold (⌘B)')
    expect(shortcutText('Quote (Ctrl+Shift+Q)', 'darwin')).toBe('Quote (⇧⌘Q)')
    expect(shortcutText('Zitat (Strg+Umschalt+Q)', 'darwin')).toBe('Zitat (⇧⌘Q)')
    expect(shortcutText('Strikethrough (Alt+Shift+5)', 'darwin')).toBe('Strikethrough (⌥⇧5)')
    expect(shortcutText('Code (Ctrl+Shift+`)', 'darwin')).toBe('Code (⇧⌘`)')
    expect(shortcutText('Source Code Mode (Ctrl+/)', 'darwin')).toBe('Source Code Mode (⌘/)')
    expect(shortcutText('Bold (Ctrl+B)', 'linux')).toBe('Bold (Ctrl+B)')
    expect(shortcutText('Bold (Ctrl+B)', 'win32')).toBe('Bold (Ctrl+B)')
    expect(shortcutText('Heading (level 2)', 'darwin')).toBe('Heading (level 2)')
  })
})

describe('windows and the program', () => {
  it('macOS keeps running without windows', () => {
    expect([quitWhenAllClosed('linux'), quitWhenAllClosed('win32'), quitWhenAllClosed('darwin')]).toEqual([true, true, false])
  })
  it('window title from the file name', () => {
    expect(windowTitle('C:\\Users\\a\\notiz.md', true, 'Untitled', 'win32')).toEqual({ name: 'notiz.md', title: '• notiz.md – blattwerk' })
    expect(windowTitle('/home/a/notiz.md', false, 'Untitled', 'linux').title).toBe('notiz.md – blattwerk')
    expect(windowTitle(null, false, 'Untitled', 'darwin').name).toBe('Untitled')
  })
  it('Windows command line: drive letters and relative paths', () => {
    const dirs = ['C:\\work\\ordner']
    const plan = parseCli(['--allow-file-access-from-files', 'D:\\notes\\a.md', '..\\b.md', 'ordner', 'c.md'], 'C:\\work', (p) => dirs.includes(p), 'win32')
    expect(plan.files).toEqual(['D:\\notes\\a.md', 'C:\\b.md', 'C:\\work\\c.md'])
    expect(plan.folders).toEqual(['C:\\work\\ordner'])
  })
  it('recent files: Windows ignores letter case and slash direction', () => {
    const list = addRecent([{ path: 'C:\\Notes\\a.md', time: 1, pinned: true }], 'c:/notes/A.md', 2, 'win32')
    expect(list).toEqual([{ path: 'c:/notes/A.md', time: 2, pinned: true }])
    expect(addRecent([{ path: '/a/A.md', time: 1 }], '/a/a.md', 2, 'linux')).toHaveLength(2)
  })
})

describe('paths in the page', () => {
  it('Windows separators and drive letters', () => {
    expect(baseName('C:\\notes\\a.md', 'win32')).toBe('a.md')
    expect(baseName('C:\\notes\\a.md', 'linux')).toBe('C:\\notes\\a.md')
    expect(dirName('C:\\notes\\a.md', 'win32')).toBe('C:\\notes')
    expect(dirName('C:\\a.md', 'win32')).toBe('C:\\')
    expect(dirName('/a.md', 'linux')).toBe('/')
    expect(isInside('C:\\Notes\\sub\\a.md', 'c:\\notes', 'win32')).toBe(true)
    expect(isInside('C:\\notes2\\a.md', 'C:\\notes', 'win32')).toBe(false)
    expect(relativeTo('C:\\notes\\sub\\a.md', 'C:\\notes', 'win32')).toBe('sub\\a.md')
    expect(relativeTo('/n/a.md', '/m', 'linux')).toBeNull()
    expect(isAbsolutePath('C:\\a', 'win32')).toBe(true)
    expect(isAbsolutePath('C:\\a', 'linux')).toBe(false)
  })
  it('the home folder as ~ on Linux and macOS', () => {
    expect(shortHome('/home/a/x/n.md', 'linux')).toBe('~/x/n.md')
    expect(shortHome('/Users/a/x/n.md', 'darwin')).toBe('~/x/n.md')
    expect(shortHome('C:\\Users\\a\\n.md', 'win32')).toBe('C:\\Users\\a\\n.md')
  })
})
