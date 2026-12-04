import { contextBridge, ipcRenderer } from 'electron'
import { filesApi } from './files'
import { exportApi } from './export'
import { diagramApi } from './diagram'
import { prefsApi, modesApi } from './prefs'
import type { LinkResult } from '../main/files/link-open'
import { imagesApi } from './images'
import { docApi } from './document'
import { windowApi } from './window'

export interface OpenedDoc {
  path: string | null
  content: string
}

/** Stylesheets after the base, in loading order; null = none. */
export interface ThemeSheets {
  name: string | null
  dark: boolean
  theme: string | null
  baseUser: string | null
  themeUser: string | null
}

/** UI language of this session; src/i18n reads it from here on first use */
const language: 'en' | 'de' = ipcRenderer.sendSync('i18n:language')
// every window (editor, preferences, export settings) declares it as the page language
window.addEventListener('DOMContentLoaded', () => (document.documentElement.lang = language))

const api = {
  language,
  /** operating system (src/platform.ts reads it) */
  platform: process.platform,
  onOpen: (cb: (doc: OpenedDoc) => void) => ipcRenderer.on('doc:open', (_e, doc: OpenedDoc) => cb(doc)),
  onTheme: (cb: (t: ThemeSheets) => void) => ipcRenderer.on('theme:apply', (_e, t: ThemeSheets) => cb(t)),
  onCommand: (cb: (cmd: string) => void) => ipcRenderer.on('cmd', (_e, cmd: string) => cb(cmd)),
  save: (content: string, saveAs: boolean): Promise<string | null> => ipcRenderer.invoke('doc:save', content, saveAs),
  setDirty: (dirty: boolean) => ipcRenderer.send('doc:dirty', dirty),
  close: () => ipcRenderer.send('win:close'),
  shotReady: () => ipcRenderer.send('shot:ready'),
  files: filesApi,
  exportSettings: exportApi,
  diagram: diagramApi,
  prefs: prefsApi,
  modes: modesApi,
  /** follow a link address (not `#anchor`): see main/files/link-open.ts */
  openLink: (href: string, rootUrl: string | null): Promise<LinkResult> => ipcRenderer.invoke('link:open', href, rootUrl),
  images: imagesApi,
  doc: docApi,
  win: windowApi,
}

export type BlattwerkApi = typeof api

contextBridge.exposeInMainWorld('blattwerk', api)
