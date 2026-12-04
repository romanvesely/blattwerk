// Bridge for preferences, modes and the preferences window. Exposed as window.blattwerk.prefs and
// window.blattwerk.modes.

import { ipcRenderer } from 'electron'
import type { Prefs } from '../prefs/schema'
import type { Action, ExternalKey } from '../prefs/form'

let cache: Prefs = ipcRenderer.sendSync('prefs:getSync')
const subs: ((p: Prefs) => void)[] = []
ipcRenderer.on('prefs:changed', (_e, p: Prefs) => {
  cache = p
  for (const s of subs) s(p)
})

export const prefsApi = {
  /** current values (kept up to date) */
  current: (): Prefs => cache,
  onChange: (cb: (p: Prefs) => void) => void subs.push(cb),
  set: (path: string, value: unknown): Promise<Prefs> => ipcRenderer.invoke('prefs:set', path, value),
  hideNotice: (id: string): Promise<void> => ipcRenderer.invoke('prefs:hideNotice', id),
  // preferences window only
  external: (keys: ExternalKey[]): Promise<{ values: Record<string, unknown>; themes: string[] }> => ipcRenderer.invoke('prefs:external', keys),
  setExternal: (key: ExternalKey, v: unknown): Promise<unknown> => ipcRenderer.invoke('prefs:setExternal', key, v),
  action: (a: Action): Promise<{ title: string; body: string; ok: boolean } | void> => ipcRenderer.invoke('prefs:action', a),
  chooseFolder: (current: string): Promise<string | null> => ipcRenderer.invoke('prefs:chooseFolder', current),
}

export interface ModeState {
  focus: boolean
  typewriter: boolean
}

// menu shortcuts: keys with a modifier or F-keys ask the main process first (see routeAccelerators)
window.addEventListener(
  'keydown',
  (e) => {
    if (!(e.ctrlKey || e.altKey || e.metaKey || /^F\d+$/.test(e.key)) || e.repeat) return
    if (['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) return
    const input = { key: e.key, code: e.code, control: e.ctrlKey, shift: e.shiftKey, alt: e.altKey, meta: e.metaKey }
    if (ipcRenderer.sendSync('menu:key', input)) {
      e.preventDefault()
      e.stopImmediatePropagation()
    }
  },
  true,
)

export const modesApi = {
  /** focus and typewriter mode hold for all windows */
  onState: (cb: (s: ModeState) => void) => ipcRenderer.on('mode:state', (_e, s: ModeState) => cb(s)),
  set: (s: Partial<ModeState>) => ipcRenderer.send('mode:set', s),
  zoom: (how: 'in' | 'out' | 'reset') => ipcRenderer.send('mode:zoom', how),
  onZoomed: (cb: (factor: number) => void) => ipcRenderer.on('mode:zoomed', (_e, f: number) => cb(f)),
  /** read-only: 0 save first, 1 enter without saving, 2 cancel */
  askSaveForReadOnly: (): Promise<number> => ipcRenderer.invoke('mode:askReadOnly'),
  setReadOnly: (on: boolean) => ipcRenderer.send('mode:readOnly', on),
}
