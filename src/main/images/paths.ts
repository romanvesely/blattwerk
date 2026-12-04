// Image destinations as written into Markdown and back to files: relative paths when
// possible, optional leading ./, URL escaping, paths below `typora-root-url` written from the root.
// Markdown always gets forward slashes; on Windows files have backslashes and drive letters
// (`C:\notes\a.png` is written as `C:/notes/a.png` when it cannot be relative). Pure, no Electron.

import { posix, win32 } from 'node:path'
import { fileURLToPath } from 'node:url'

type Platform = NodeJS.Platform
const pathOf = (platform: Platform) => (platform === 'win32' ? win32 : posix)
/** `C:\…`, `C:/…`, `\\server\share…` (Windows only; `//host/…` stays a web address). */
const winAbsolute = (s: string) => /^[a-z]:[\\/]/i.test(s) || /^\\\\[^\\/]/.test(s)
const slashes = (s: string) => s.replace(/\\/g, '/')

export interface DestOptions {
  /** folder of the document; null when unsaved */
  docDir: string | null
  /** absolute folder from `typora-root-url` (local roots only) */
  rootDir: string | null
  relative: boolean
  dotSlash: boolean
  escape: boolean
  /** system the paths come from (default: this one) */
  platform?: Platform
}

const SCHEME = /^[a-z][a-z0-9+.-]*:/i

/** Percent-encodes what breaks a Markdown destination or a URL; letters beyond ASCII stay readable. */
export function escapeDest(p: string): string {
  return p.replace(/[\x00-\x20"%<>\\^`{|}()#?\x7f]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0'))
}

/** Destination text: escaped, or in <…> when spaces or unbalanced parentheses would end it early. */
export function writeDest(p: string, escape: boolean): string {
  if (escape) return escapeDest(p)
  let depth = 0
  let balanced = true
  for (const c of p) {
    if (c === '(') depth++
    else if (c === ')' && --depth < 0) balanced = false
  }
  if (/[\s<>]/.test(p) || !balanced || depth !== 0) return '<' + p.replace(/[<>]/g, (c) => '\\' + c) + '>'
  return p
}

/** `file` relative to `dir` with forward slashes; null when it lies outside (or on another drive). */
function below(file: string, dir: string, platform: Platform): string | null {
  const rel = pathOf(platform).relative(dir, file)
  if (rel === '..' || rel.startsWith('..' + pathOf(platform).sep) || pathOf(platform).isAbsolute(rel)) return null
  return slashes(rel)
}

/** Path of `file` as it goes into Markdown (not yet escaped). */
export function destPath(file: string, o: DestOptions): string {
  const platform = o.platform ?? process.platform
  const P = pathOf(platform)
  const rooted = o.rootDir ? below(file, o.rootDir, platform) : null
  if (rooted !== null) return '/' + rooted
  if (o.relative && o.docDir) {
    const rel = P.relative(o.docDir, file)
    // another drive (Windows): no relative path exists
    if (!P.isAbsolute(rel)) {
      const r = slashes(rel)
      return o.dotSlash && !r.startsWith('../') ? './' + r : r
    }
  }
  return platform === 'win32' ? slashes(file) : file
}

/** Markdown destination for a file or URL. */
export function markdownDest(fileOrUrl: string, o: DestOptions): string {
  const file = (o.platform ?? process.platform) === 'win32' && winAbsolute(fileOrUrl)
  if (!file && SCHEME.test(fileOrUrl)) return fileOrUrl.replace(/[\s<>()]/g, (c) => encodeURIComponent(c).replace('(', '%28').replace(')', '%29'))
  return writeDest(destPath(fileOrUrl, o), o.escape)
}

export type Resolved = { kind: 'file'; path: string } | { kind: 'url'; url: string } | { kind: 'other' }

/** Raw destination text (as in the source) -> file or URL. */
export function resolveDest(raw: string, docDir: string | null, rootDir: string | null, platform: Platform = process.platform): Resolved {
  const P = pathOf(platform)
  const win = platform === 'win32'
  let s = raw.trim()
  if (s.startsWith('<') && s.endsWith('>')) s = s.slice(1, -1)
  // Markdown escapes; a Windows path keeps its backslashes (`C:\[x]` is rare, `C:\notes` common)
  if (!(win && winAbsolute(s))) s = s.replace(/\\([!-/:-@[-`{-~])/g, '$1')
  if (win && winAbsolute(s)) return { kind: 'file', path: P.normalize(decodeSafe(s)) }
  if (/^https?:\/\//i.test(s) || s.startsWith('//')) return { kind: 'url', url: s.startsWith('//') ? 'https:' + s : s }
  if (/^file:/i.test(s)) {
    try {
      return { kind: 'file', path: fileURLToPath(s, { windows: win }) }
    } catch {
      return { kind: 'other' }
    }
  }
  if (SCHEME.test(s)) return { kind: 'other' }
  s = decodeSafe(s.replace(/[?#].*$/, ''))
  if (s === '~' || s.startsWith('~/')) return { kind: 'other' }
  if (rootDir) return { kind: 'file', path: P.join(rootDir, s.replace(/^[\\/]+/, '')) }
  if (s.startsWith('/')) {
    // Windows: from the top of the document's drive
    if (win) return docDir ? { kind: 'file', path: P.join(P.parse(docDir).root, s) } : { kind: 'other' }
    return { kind: 'file', path: P.normalize(s) }
  }
  if (!docDir) return { kind: 'other' }
  return { kind: 'file', path: P.join(docDir, s) }
}

function decodeSafe(s: string): string {
  try {
    return decodeURIComponent(s)
  } catch {
    return s
  }
}

/** Local folder from a `typora-root-url` value; null for web roots or an unsaved document with a relative root. */
export function rootDirOf(root: string | null, docDir: string | null, platform: Platform = process.platform): string | null {
  if (!root) return null
  const P = pathOf(platform)
  const win = platform === 'win32'
  const trim = (p: string) => (p.length > P.parse(p).root.length ? p.replace(/[\\/]+$/, '') : p)
  if (win && winAbsolute(root)) return trim(P.normalize(root))
  if (SCHEME.test(root)) return /^file:/i.test(root) ? fileURLToPath(root, { windows: win }) : null
  if (root.startsWith('/')) {
    if (!win) return trim(P.normalize(root))
    return docDir ? trim(P.join(P.parse(docDir).root, root)) : null
  }
  return docDir ? trim(P.join(docDir, root)) : null
}
