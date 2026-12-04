// The menu bar per system. main.ts builds the menus' own items; this file puts them in order:
//
//   Linux, Windows: File (… Close, Quit), Edit, Paragraph, Format, Themes, View, Help (… About)
//   macOS:          blattwerk (About, Services, Hide, Hide Others, Show All, Quit), File (… Close),
//                   Edit, Paragraph, Format, Themes, View, Window, Help (without About)
//
// Pure (no Electron at run time), so tests check the layout for every system.

import type { MenuItemConstructorOptions } from 'electron'
import { menuLabel } from '../i18n'

export const WEBSITE = 'https://github.com/romanvesely/blattwerk'
export const ISSUES = `${WEBSITE}/issues`
/** File with the license texts of the bundled libraries (next to the program's resources). */
export const LICENSES_FILE = 'THIRD_PARTY_LICENSES'

export interface MenuParts {
  appName: string
  /** File menu without Quit */
  file: MenuItemConstructorOptions[]
  edit: MenuItemConstructorOptions[]
  paragraph: MenuItemConstructorOptions[]
  format: MenuItemConstructorOptions[]
  themes: MenuItemConstructorOptions[]
  view: MenuItemConstructorOptions[]
  /** Help › About blattwerk (Linux, Windows) */
  about(): void
  openUrl(url: string): void
}

const sep: MenuItemConstructorOptions = { type: 'separator' }

/** On macOS About sits in the application menu only. */
function helpMenuItems(parts: Pick<MenuParts, 'about' | 'openUrl'>, mac: boolean): MenuItemConstructorOptions[] {
  return [
    { id: 'help-website', ...menuLabel('menu.help.website'), click: () => parts.openUrl(WEBSITE) },
    { id: 'help-issue', ...menuLabel('menu.help.reportIssue'), click: () => parts.openUrl(ISSUES) },
    ...(mac ? [] : [sep, { id: 'help-about', ...menuLabel('menu.help.about'), click: () => parts.about() }]),
  ]
}

function appMenu(name: string): MenuItemConstructorOptions {
  return {
    label: name,
    submenu: [
      { ...menuLabel('menu.app.about', { name }), role: 'about' },
      sep,
      { ...menuLabel('menu.app.services'), role: 'services' },
      sep,
      { ...menuLabel('menu.app.hide', { name }), role: 'hide' },
      { ...menuLabel('menu.app.hideOthers'), role: 'hideOthers' },
      { ...menuLabel('menu.app.showAll'), role: 'unhide' },
      sep,
      { ...menuLabel('menu.app.quit', { name }), accelerator: 'CmdOrCtrl+Q', role: 'quit' },
    ],
  }
}

export function menuTemplate(platform: NodeJS.Platform, parts: MenuParts): MenuItemConstructorOptions[] {
  const mac = platform === 'darwin'
  const quit: MenuItemConstructorOptions = { ...menuLabel('menu.file.quit'), accelerator: 'CmdOrCtrl+Q', role: 'quit' }
  return [
    ...(mac ? [appMenu(parts.appName)] : []),
    { ...menuLabel('menu.file'), submenu: mac ? parts.file : [...parts.file, quit] },
    { ...menuLabel('menu.edit'), submenu: parts.edit },
    { ...menuLabel('menu.paragraph'), submenu: parts.paragraph },
    { ...menuLabel('menu.format'), submenu: parts.format },
    { ...menuLabel('menu.themes'), submenu: parts.themes },
    { ...menuLabel('menu.view'), submenu: parts.view },
    // the system fills the Window menu (minimize, zoom, the open windows)
    ...(mac ? [{ ...menuLabel('menu.window'), role: 'windowMenu' } as MenuItemConstructorOptions] : []),
    // role help: macOS adds its search field
    { ...menuLabel('menu.help'), ...(mac ? { role: 'help' as const } : {}), submenu: helpMenuItems(parts, mac) },
  ]
}
