// The operating system, the same way in every process: the main process and tests read
// process.platform, a page reads what its preload exposes (window.blattwerk.platform).
// Plus what follows from it for keys: the Command key takes the place of Ctrl on macOS.

let current: string | null = null

export function platform(): string {
  current ??= (globalThis as { blattwerk?: { platform?: string } }).blattwerk?.platform ?? (typeof process !== 'undefined' ? process.platform : 'linux')
  return current
}

/** Tests: pretend to run on `p` (null: back to the real system). */
export const setPlatform = (p: string | null) => {
  current = p
}

export const isMac = (p: string = platform()) => p === 'darwin'
export const isWindows = (p: string = platform()) => p === 'win32'

/** Is the shortcut modifier held: Command on macOS, Ctrl elsewhere. */
export const modKey = (e: { ctrlKey: boolean; metaKey: boolean }, p: string = platform()) => (isMac(p) ? e.metaKey : e.ctrlKey)

/** The modifier's name in CodeMirror 5 key maps ("Cmd-Z" / "Ctrl-Z"). */
export const cmMod = (p: string = platform()) => (isMac(p) ? 'Cmd' : 'Ctrl')

// macOS writes shortcuts as symbols in a fixed order: Control, Option, Shift, Command
const MAC_MODS: [RegExp, string][] = [
  [/^(alt|option)$/i, '⌥'],
  [/^(shift|umschalt)$/i, '⇧'],
  [/^(ctrl|strg|cmd|cmdorctrl)$/i, '⌘'],
]

/**
 * Shortcuts in parentheses as written in the UI texts ("Bold (Ctrl+B)", "Zitat (Strg+Umschalt+Q)")
 * in the system's way: unchanged on Linux and Windows, "Bold (⌘B)", "Zitat (⇧⌘Q)" on macOS.
 */
export function shortcutText(text: string, p: string = platform()): string {
  if (!isMac(p)) return text
  return text.replace(/\(((?:(?:Ctrl|Strg|Alt|Shift|Umschalt)\+)+)([^)]+)\)/g, (_m, mods: string, key: string) => {
    const names = mods.split('+').filter(Boolean)
    const symbols = MAC_MODS.filter(([re]) => names.some((n) => re.test(n))).map(([, s]) => s)
    return `(${symbols.join('')}${key})`
  })
}

/** The shortcut modifier named in running text ("Zoom with Ctrl …", "Strg+C …"): Cmd on macOS. */
export const modWord = (text: string, p: string = platform()) => (isMac(p) ? text.replace(/\b(Ctrl|Strg)\b/g, 'Cmd') : text)

// ---- file paths as the main process hands them over (pages have no node:path) ----

/** Index of the last path separator: `/`, on Windows also `\`. */
export const lastSep = (path: string, p: string = platform()) => Math.max(path.lastIndexOf('/'), isWindows(p) ? path.lastIndexOf('\\') : -1)

/** `/…`; on Windows `C:\…`, `C:/…` or `\\server\…`. */
export const isAbsolutePath = (path: string, p: string = platform()) => (isWindows(p) ? /^([a-z]:)?[\\/]/i.test(path) : path.startsWith('/'))

export const baseName = (path: string, p: string = platform()) => path.slice(lastSep(path, p) + 1)

/** Parent folder; the top stays itself (`/`, `C:\`). */
export function dirName(path: string, p: string = platform()): string {
  const i = lastSep(path, p)
  if (isWindows(p) && /^[a-z]:[\\/]/i.test(path) && i <= 2) return path.slice(0, 3)
  return path.slice(0, Math.max(i, 1))
}

/** `path` is `root` or lies below it (Windows: letter case does not count). */
export function isInside(path: string, root: string, p: string = platform()): boolean {
  if (isWindows(p)) {
    const a = path.replace(/\//g, '\\').toLowerCase()
    const r = root.replace(/\//g, '\\').toLowerCase()
    return a === r || a.startsWith(r.endsWith('\\') ? r : r + '\\')
  }
  return path === root || path.startsWith(root.endsWith('/') ? root : root + '/')
}

/** `path` below `root` as a relative path ('' for the root itself); null outside. */
export function relativeTo(path: string, root: string, p: string = platform()): string | null {
  if (!isInside(path, root, p)) return null
  return path.slice(root.length).replace(/^[\\/]+/, '')
}

/** Home folder as `~` (Linux /home/<user>, macOS /Users/<user>); Windows paths stay as they are. */
export const shortHome = (path: string, p: string = platform()) => (isWindows(p) ? path : path.replace(/^\/(home|Users)\/[^/]+/, '~'))
