// @vitest-environment jsdom
// Window style: frame options and title bar per platform, preference, conf.user.json entry.
import { describe, it, expect } from 'vitest'
import { autoHideMenuBar, bodyClasses, frameOptions, windowChrome } from '../src/main/window-frame'
import { buildTitleBar } from '../src/renderer/titlebar'
import { mergePrefs } from '../src/prefs/merge'
import { DEFAULT_PREFS } from '../src/prefs/schema'
import { prefControls } from '../src/prefs/form'
import { defaultConfText, readConf, setConfValue } from '../src/prefs/conf'

describe('Window frame per platform', () => {
  it('unibody: frameless on Linux and Windows, hidden inset title bar on macOS', () => {
    expect(frameOptions('unibody', 'linux')).toEqual({ frame: false })
    expect(frameOptions('unibody', 'win32')).toEqual({ frame: false })
    expect(frameOptions('unibody', 'darwin')).toEqual({ titleBarStyle: 'hiddenInset' })
    expect(windowChrome('unibody', 'linux')).toBe('custom')
    expect(windowChrome('unibody', 'win32')).toBe('custom')
    expect(windowChrome('unibody', 'darwin')).toBe('mac')
  })
  it('classic: the system frame everywhere', () => {
    for (const p of ['linux', 'win32', 'darwin'] as const) {
      expect(frameOptions('classic', p)).toEqual({})
      expect(windowChrome('classic', p)).toBe('native')
    }
  })
  it('body classes for themes', () => {
    expect(bodyClasses('custom')).toEqual(['bw-unibody'])
    expect(bodyClasses('mac')).toEqual(['bw-unibody', 'mac-seamless-mode'])
    expect(bodyClasses('native')).toEqual(['native-window'])
  })
  it('the menu bar hides until Alt only in classic windows', () => {
    expect(autoHideMenuBar('native', true)).toBe(true)
    expect(autoHideMenuBar('native', false)).toBe(false)
    expect(autoHideMenuBar('custom', true)).toBe(false)
    expect(autoHideMenuBar('mac', true)).toBe(false)
  })
})

describe('Title bar', () => {
  const ids = (bar: HTMLElement | null) => [...(bar?.querySelectorAll('[id]') ?? [])].map((e) => e.id)
  it('Linux and Windows: menu button, file name, window buttons', () => {
    const bar = buildTitleBar('custom')!
    expect(bar.id).toBe('top-titlebar')
    expect(ids(bar)).toEqual(['w-titlebar-left', 'w-menu-btn', 'w-titlebar-title', 'w-titlebar-right', 'w-min', 'w-max', 'w-restore', 'w-close'])
    for (const id of ['w-menu-btn', 'w-min', 'w-max', 'w-restore', 'w-close']) {
      const b = bar.querySelector('#' + id)!
      expect(b.className).toBe('btn toolbar-icon')
      expect(b.getAttribute('aria-label')).toBeTruthy()
      expect(b.querySelector('svg')).not.toBeNull()
    }
    expect(bar.querySelector<HTMLElement>('#w-restore')!.hidden).toBe(true)
  })
  it('macOS: only the drag area with the file name, the system draws its buttons', () => {
    const bar = buildTitleBar('mac')!
    expect(ids(bar)).toEqual(['w-titlebar-left', 'w-titlebar-title'])
    expect(bar.querySelector('.btn')).toBeNull()
  })
  it('classic: none', () => {
    expect(buildTitleBar('native')).toBeNull()
  })
})

describe('Preference and advanced setting', () => {
  it('windowStyle: unibody by default, classic selectable, nothing else', () => {
    expect(DEFAULT_PREFS.appearance.windowStyle).toBe('unibody')
    expect(mergePrefs({ appearance: { windowStyle: 'classic' } }).appearance.windowStyle).toBe('classic')
    expect(mergePrefs({ appearance: { windowStyle: 'seamless' } }).appearance.windowStyle).toBe('unibody')
    const c = prefControls().find((x) => x.path === 'appearance.windowStyle')!
    expect(c.kind === 'select' && c.options.map((o) => o[0])).toEqual(['unibody', 'classic'])
    expect(c.hint).toMatch(/restart/)
  })
  it('setConfValue changes the entry and keeps the comments', () => {
    const text = defaultConfText()
    const on = setConfValue(text, 'autoHideMenuBar', true)
    expect(readConf(on).conf.autoHideMenuBar).toBe(true)
    expect(on.replace('"autoHideMenuBar": true', '"autoHideMenuBar": false')).toBe(text)
    expect(readConf(setConfValue(on, 'autoHideMenuBar', false)).conf.autoHideMenuBar).toBe(false)
  })
  it('setConfValue ignores comments, strings and nested keys, and adds a missing entry', () => {
    const text = '{\n  // "autoHideMenuBar": false\n  "keyBinding": { "autoHideMenuBar": "x" },\n  "flags": [["autoHideMenuBar"]],\n}\n'
    const out = setConfValue(text, 'autoHideMenuBar', true)
    expect(out.startsWith('{\n  "autoHideMenuBar": true,')).toBe(true)
    expect(out).toContain('// "autoHideMenuBar": false')
    expect(readConf(out).conf.autoHideMenuBar).toBe(true)
    expect(readConf(out).conf.keyBinding).toEqual({ autoHideMenuBar: 'x' })
    expect(setConfValue('', 'autoHideMenuBar', true)).toBe('{\n  "autoHideMenuBar": true,\n}\n')
  })
})
