// Bridge for the editor window's own title bar. Exposed as window.blattwerk.win.

import { ipcRenderer, webFrame } from 'electron'
import type { Chrome } from '../main/window-frame'
import type { TitleBarState } from '../main/window-chrome'

export const windowApi = {
  /** how this window is framed (fixed for the session) */
  chrome: (): Chrome => ipcRenderer.sendSync('win:chrome'),
  onState: (cb: (s: TitleBarState) => void) => ipcRenderer.on('win:state', (_e, s: TitleBarState) => cb(s)),
  /** `doubleClick`: maximize from a double click on the bar (skipped if the system did it already) */
  control: (action: 'minimize' | 'maximize' | 'close', doubleClick = false) => ipcRenderer.send('win:control', action, doubleClick),
  /** application menu as a popup at (x, y) in CSS pixels, or at the mouse pointer */
  menu: (at?: { x: number; y: number }) => ipcRenderer.send('win:menu', at),
  zoomFactor: (): number => webFrame.getZoomFactor(),
}
