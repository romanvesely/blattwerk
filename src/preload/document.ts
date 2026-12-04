// Bridge for documents: drafts, autosave, rename, clipboard writes, spell checking.
// Exposed as window.blattwerk.doc.

import { ipcRenderer } from 'electron'

export interface DraftInfo {
  file: string
  name: string
  time: number
  size: number
  preview: string
}

const on = <T>(channel: string) => (cb: (v: T) => void) => void ipcRenderer.on(channel, (_e, v: T) => cb(v))

export const docApi = {
  init: (): Promise<{ autoSaveMinutes: number; languages: { id: string; label: string }[] }> => ipcRenderer.invoke('doc:init'),
  /** current content while there are unsaved changes; null: nothing to keep */
  draft: (content: string | null) => ipcRenderer.send('doc:draft', content),
  autosaveTick: () => ipcRenderer.send('doc:autosave'),
  rename: (name: string): Promise<{ ok: boolean; error?: string }> => ipcRenderer.invoke('doc:rename', name),
  writeClipboard: (data: { text?: string; html?: string }): Promise<void> => ipcRenderer.invoke('doc:clipboard', data),
  /** content to show as unsaved changes (restored draft, duplicate of an untitled document) */
  onLoadDirty: on<string>('doc:loadDirty'),
  onPastePlain: on<string>('doc:pastePlain'),
  onSwitchedTo: on<string>('doc:switchedTo'),
  onMoved: on<{ path: string; assets: [string, string] | null }>('doc:moved'),
  // drafts (preferences window)
  drafts: (): Promise<DraftInfo[]> => ipcRenderer.invoke('doc:drafts'),
  openDraft: (file: string): Promise<DraftInfo[]> => ipcRenderer.invoke('doc:draftOpen', file),
  deleteDraft: (file: string): Promise<DraftInfo[]> => ipcRenderer.invoke('doc:draftDelete', file),
  draftFolder: () => ipcRenderer.send('doc:draftFolder'),
  // spelling
  spellCheck: (lang: string, words: string[]): Promise<string[]> => ipcRenderer.invoke('spell:check', lang, words),
  spellSuggest: (lang: string, word: string): Promise<{ suggestions: string[]; learned: boolean }> => ipcRenderer.invoke('spell:suggest', lang, word),
  spellAvailable: (lang: string): Promise<boolean> => ipcRenderer.invoke('spell:available', lang),
  spellLearn: (word: string, learn: boolean): Promise<void> => ipcRenderer.invoke('spell:learn', word, learn),
  onSpellChanged: (cb: () => void) => void ipcRenderer.on('spell:changed', () => cb()),
}
