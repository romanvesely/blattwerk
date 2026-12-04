// Image destinations -> URLs the renderer can load.
// Relative paths resolve against the document's folder; `typora-root-url` in the
// YAML header replaces that base (relative root: against the document's folder),
// and also serves paths starting with `/`.

import { isWindows, platform as currentPlatform } from '../platform'

const SCHEME = /^[a-z][a-z0-9+.-]*:/i

/** `typora-root-url` from a YAML header at the very start of the document. */
export function yamlRootUrl(source: string): string | null {
  const m = /^---[ \t]*\r?\n([\s\S]*?)\r?\n(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/.exec(source)
  if (!m) return null
  const line = /^typora-root-url:[ \t]*(.*?)[ \t]*$/m.exec(m[1])
  if (!line) return null
  const v = line[1].replace(/^(['"])(.*)\1$/, '$2')
  return v || null
}

/** Windows: `C:\…`, `C:/…` or `\\server\share…`. */
const winAbsolute = (p: string) => /^[a-z]:[\\/]/i.test(p) || /^\\\\[^\\/]/.test(p)
const encodeSegments = (p: string) => p.split('/').map((s) => encodeURIComponent(s)).join('/')

/** file:// URL of a folder (trailing slash), every segment encoded; Windows: file:///C:/… and file://server/share/…. */
function dirUrl(dir: string, win: boolean): string {
  let d = win ? dir.replace(/\\/g, '/') : dir
  if (!d.endsWith('/')) d += '/'
  if (win && /^[a-z]:\//i.test(d)) return 'file:///' + d.slice(0, 2) + encodeSegments(d.slice(2))
  if (win && d.startsWith('//')) return 'file://' + encodeSegments(d.slice(2))
  return 'file://' + encodeSegments(d)
}

const dirOf = (path: string, win: boolean) => path.slice(0, Math.max(path.lastIndexOf('/'), win ? path.lastIndexOf('\\') : -1) + 1) || '/'

/**
 * `docPath`: the document as the system writes it (`/home/a/n.md`, `C:\notes\n.md`).
 * Destinations may use backslashes on Windows; the platform comes from the preload by default.
 */
export function makeImageResolver(docPath: string | null, source: string, platform = currentPlatform()): (src: string) => string {
  const win = isWindows(platform)
  const docDir = docPath ? dirUrl(dirOf(docPath, win), win) : null
  let root = yamlRootUrl(source)
  let rootUrl: string | null = null
  if (root) {
    if (win) root = root.replace(/\\/g, '/')
    if (!root.endsWith('/')) root += '/'
    if (win && winAbsolute(root)) rootUrl = dirUrl(root, win)
    else if (SCHEME.test(root)) rootUrl = root
    // Windows: `/…` starts at the top of the document's drive
    else if (root.startsWith('/') && !(win && docDir)) rootUrl = dirUrl(root, win)
    else if (docDir) rootUrl = new URL(encodeSegments(root), docDir).href
  }
  return (src: string) => {
    if (!src) return src
    if (win && winAbsolute(src)) {
      const s = src.replace(/\\/g, '/')
      return s.startsWith('//') ? 'file:' + s : 'file:///' + s
    }
    if (SCHEME.test(src) || src.startsWith('//')) return src
    if (win) src = src.replace(/\\/g, '/')
    try {
      if (rootUrl) return new URL(src.replace(/^\/+/, ''), rootUrl).href
      if (src.startsWith('/') && !(win && docDir)) return 'file://' + src
      if (docDir) return new URL(src, docDir).href
    } catch {
      /* unusable path: leave as is, the picture then shows as broken */
    }
    return src
  }
}
