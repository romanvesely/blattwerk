// Window style of editor windows (preference appearance.windowStyle, read once per session).
// Pure decisions only, so they can be tested for every platform; main/window-chrome.ts applies them.
//
//   unibody, Linux and Windows: no system frame and no menu bar; the editor draws a slim title bar
//                               with a menu button and its own window buttons ('custom')
//   unibody, macOS:             hidden inset title bar; the page draws only a drag area with the
//                               file name, the system keeps its buttons and the menu bar ('mac')
//   classic:                    system frame with the menu bar, as before ('native')

import type { BrowserWindowConstructorOptions } from 'electron'

export type WindowStyle = 'unibody' | 'classic'
export type Chrome = 'custom' | 'mac' | 'native'

export function windowChrome(style: WindowStyle, platform: NodeJS.Platform): Chrome {
  if (style !== 'unibody') return 'native'
  return platform === 'darwin' ? 'mac' : 'custom'
}

/** Options for new BrowserWindow() of an editor window. */
export function frameOptions(style: WindowStyle, platform: NodeJS.Platform): BrowserWindowConstructorOptions {
  switch (windowChrome(style, platform)) {
    case 'custom':
      return { frame: false }
    case 'mac':
      return { titleBarStyle: 'hiddenInset' }
    case 'native':
      return {}
  }
}

/** Classes on <body> for the chosen chrome (themes key on .native-window and .mac-seamless-mode). */
export function bodyClasses(chrome: Chrome): string[] {
  switch (chrome) {
    case 'custom':
      return ['bw-unibody']
    case 'mac':
      return ['bw-unibody', 'mac-seamless-mode']
    case 'native':
      return ['native-window']
  }
}

/** The menu bar hides until Alt is pressed: only with the system frame (classic). */
export const autoHideMenuBar = (chrome: Chrome, confValue: boolean) => chrome === 'native' && confValue
