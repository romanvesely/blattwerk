// Shared shapes between the file side of the main process and the sidebar.

export interface FileEntry {
  path: string
  /** path relative to the opened folder, with "/" */
  rel: string
  name: string
  isDir: boolean
  mtime: number
  ctime: number
  /** markdown files: first heading (or first line) and a short excerpt */
  title?: string
  excerpt?: string
}

export interface FolderListing {
  root: string
  entries: FileEntry[]
  /** listing was cut at the entry limit */
  truncated: boolean
  ms: number
}

export interface FileFilter {
  showHidden: boolean
  /** all file types instead of markdown and text only */
  allFiles: boolean
  /** extra patterns, separated by comma or space; "!pattern" excludes */
  glob: string
}

export type SortKey = 'natural' | 'alpha' | 'mtime' | 'ctime'

export interface SortOrder {
  key: SortKey
  desc: boolean
  foldersFirst: boolean
}

export type StartupMode = 'new' | 'lastFolder' | 'lastSession' | 'folder'

export interface RecentItem {
  path: string
  pinned?: boolean
  time: number
}

export interface Recent {
  files: RecentItem[]
  folders: RecentItem[]
}

export type FileAction =
  | { kind: 'newFile'; dir: string; name?: string }
  | { kind: 'newFolder'; dir: string; name?: string }
  | { kind: 'rename'; path: string; name: string }
  | { kind: 'move'; path: string; dir: string }
  | { kind: 'trash'; path: string }

export interface ActionResult {
  ok: boolean
  error?: string
  /** path created or moved to */
  path?: string
  /** label of the action that undo would revert now */
  undoLabel?: string | null
}

export interface SearchOptions {
  query: string
  caseSensitive: boolean
  wholeWord: boolean
  regex: boolean
}

export interface SearchHit {
  line: number
  text: string
  /** match ranges in text (UTF-16 offsets) */
  ranges: [number, number][]
}

export interface SearchFileResult {
  path: string
  rel: string
  hits: SearchHit[]
}

export interface SearchResult {
  files: SearchFileResult[]
  total: number
  truncated: boolean
  error?: string
}

export interface QuickOpenSource {
  root: string | null
  /** files of the open folder */
  inFolder: string[]
  /** files under recently used folders (not the open one) */
  inRecentFolders: string[]
  recentFiles: string[]
  recentFolders: string[]
}
