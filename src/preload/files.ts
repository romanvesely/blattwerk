// Bridge for the sidebar (files, folder, search, recent items). Exposed as window.blattwerk.files.

import { ipcRenderer } from 'electron'
import type { SidebarSettings } from '../main/files/settings'
import type { ActionResult, FileAction, FolderListing, QuickOpenSource, Recent, SearchOptions, SearchResult } from '../main/files/types'

export const filesApi = {
  init: (): Promise<{ folder: string | null; sidebar: SidebarSettings; recent: Recent; script: string[]; outlineOnStart: boolean }> => ipcRenderer.invoke('files:init'),
  setFolder: (root: string | null): Promise<{ ok: boolean; listing?: FolderListing | null; error?: string }> => ipcRenderer.invoke('files:setFolder', root),
  relist: (): Promise<FolderListing | null> => ipcRenderer.invoke('files:relist'),
  saveSidebar: (part: Partial<SidebarSettings>): Promise<FolderListing | null> => ipcRenderer.invoke('files:saveSidebar', part),
  openDoc: (path: string): Promise<string> => ipcRenderer.invoke('files:openDoc', path),
  docOpened: (path: string | null) => ipcRenderer.send('files:docOpened', path),
  docMoved: (path: string) => ipcRenderer.send('files:docMoved', path),
  askUnsaved: (name: string): Promise<'save' | 'discard' | 'cancel'> => ipcRenderer.invoke('files:askUnsaved', name),
  action: (a: FileAction): Promise<ActionResult> => ipcRenderer.invoke('files:action', a),
  undo: (): Promise<ActionResult> => ipcRenderer.invoke('files:undo'),
  undoLabel: (): Promise<string | null> => ipcRenderer.invoke('files:undoLabel'),
  copyPath: (p: string) => ipcRenderer.send('files:copyPath', p),
  showInFolder: (p: string) => ipcRenderer.send('files:showInFolder', p),
  openWindow: (p: string) => ipcRenderer.send('files:openWindow', p),
  openFolderDialog: () => ipcRenderer.send('files:openFolderDialog'),
  search: (o: SearchOptions): Promise<SearchResult> => ipcRenderer.invoke('files:search', o),
  quickSource: (): Promise<QuickOpenSource> => ipcRenderer.invoke('files:quickSource'),
  recentOp: (op: { kind: 'pin' | 'remove' | 'clear'; list?: 'files' | 'folders'; path?: string }): Promise<Recent> => ipcRenderer.invoke('files:recentOp', op),
  onChanged: (cb: (l: FolderListing) => void) => ipcRenderer.on('files:changed', (_e, l: FolderListing) => cb(l)),
  onRecent: (cb: (r: Recent) => void) => ipcRenderer.on('files:recent', (_e, r: Recent) => cb(r)),
  onCommand: (cb: (cmd: string) => void) => ipcRenderer.on('sidebar:cmd', (_e, cmd: string) => cb(cmd)),
}

export type FilesApi = typeof filesApi
