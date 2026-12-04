// Settings file settings.json in the settings folder (app-dirs.ts): read, merge a part, write atomically.
// Other parts of the app may own other keys; we only replace the keys we are given.

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { configDir } from '../app-dirs'
import type { FileFilter, Recent, RecentItem, SortOrder, StartupMode } from './types'

export const settingsPath = () => join(configDir(), 'settings.json')

export interface SidebarSettings {
  visible: boolean
  view: 'outline' | 'list' | 'tree'
  sort: SortOrder
  filter: FileFilter
  /** outline as flat list instead of a collapsible tree */
  outlineFlat: boolean
}

export interface FileSettings {
  sidebar: SidebarSettings
  recent: Recent
  /** record recently used files and folders */
  recordRecent: boolean
  startup: { mode: StartupMode; folder: string | null }
  /** what was open last time: per window a file and a folder */
  session: { windows: { file: string | null; folder: string | null }[] }
}

export const defaults: FileSettings = {
  sidebar: {
    visible: false,
    view: 'tree',
    sort: { key: 'natural', desc: false, foldersFirst: true },
    filter: { showHidden: false, allFiles: false, glob: '' },
    outlineFlat: false,
  },
  recent: { files: [], folders: [] },
  recordRecent: true,
  startup: { mode: 'new', folder: null },
  session: { windows: [] },
}

function readAll(): Record<string, unknown> {
  try {
    return JSON.parse(readFileSync(settingsPath(), 'utf8'))
  } catch {
    return {}
  }
}

export function loadSettings(): FileSettings {
  const all = readAll() as Partial<FileSettings>
  return {
    sidebar: { ...defaults.sidebar, ...all.sidebar, sort: { ...defaults.sidebar.sort, ...all.sidebar?.sort }, filter: { ...defaults.sidebar.filter, ...all.sidebar?.filter } },
    recent: { files: all.recent?.files ?? [], folders: all.recent?.folders ?? [] },
    recordRecent: all.recordRecent ?? true,
    startup: { ...defaults.startup, ...all.startup },
    session: { windows: all.session?.windows ?? [] },
  }
}

export function saveSettings(part: Partial<FileSettings>) {
  const all = { ...readAll(), ...part }
  const dir = configDir()
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
  const tmp = settingsPath() + '.tmp'
  writeFileSync(tmp, JSON.stringify(all, null, 2) + '\n')
  renameSync(tmp, settingsPath())
}

export const RECENT_MAX = 20

/** Same file? Windows ignores letter case and takes / for \\. */
export const samePath = (a: string, b: string, platform: NodeJS.Platform = process.platform) =>
  platform === 'win32' ? a.replace(/\//g, '\\').toLowerCase() === b.replace(/\//g, '\\').toLowerCase() : a === b

/** Put `path` at the front; pinned entries stay, unpinned ones beyond the limit drop off. */
export function addRecent(list: RecentItem[], path: string, now = Date.now(), platform: NodeJS.Platform = process.platform): RecentItem[] {
  const old = list.find((r) => samePath(r.path, path, platform))
  const rest = list.filter((r) => !samePath(r.path, path, platform))
  const next = [{ path, time: now, ...(old?.pinned ? { pinned: true } : {}) }, ...rest]
  let unpinned = 0
  return next.filter((r) => r.pinned || ++unpinned <= RECENT_MAX)
}

/** Clearing keeps pinned entries. */
export const clearRecent = (list: RecentItem[]) => list.filter((r) => r.pinned)

/** Pinned first, then most recent. */
export const orderRecent = (list: RecentItem[]) => [...list].sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || b.time - a.time)
