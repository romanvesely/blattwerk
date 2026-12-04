// Where a link address points: in the document (`#anchor`), outside (URL), or to a local file.
// Local paths: relative to the document folder (or to `typora-root-url`), absolute, or `file:`;
// the extension is optional (`file` finds `file.md`), `file.md#anchor` carries an anchor.
// Windows: `C:\notes\a.md`, `C:/notes/a.md`, `\\server\share\a.md` and backslashes in relative
// paths; `/a.md` starts at the top of the document's drive. No electron imports: used by tests directly.

import { existsSync, statSync } from 'node:fs'
import { posix, win32 } from 'node:path'
import { fileURLToPath } from 'node:url'
import { MARKDOWN_EXT } from './filter'
import { t } from '../../i18n'

export type LinkTarget =
  | { kind: 'anchor'; anchor: string }
  | { kind: 'external'; url: string }
  | { kind: 'error'; message: string }
  | {
      kind: 'file'
      path: string
      anchor: string
      exists: boolean
      isDir: boolean
      markdown: boolean
      /** missing target: what can be created (`either`: `path` as file, `folder` as folder) */
      create?: 'file' | 'folder' | 'either' | null
      folder?: string
    }

export interface Fs {
  exists(p: string): boolean
  isDir(p: string): boolean
}

export const realFs: Fs = {
  exists: existsSync,
  isDir: (p) => {
    try {
      return statSync(p).isDirectory()
    } catch {
      return false
    }
  },
}

const SCHEME = /^[a-z][a-z0-9+.-]*:/i
/** extensions tried for a path without one */
const TRY_EXT = ['.md', '.markdown']

type Platform = NodeJS.Platform
const pathOf = (platform: Platform) => (platform === 'win32' ? win32 : posix)
/** Windows: drive letter or UNC path, which SCHEME would take for an address. */
const winAbsolute = (s: string) => /^[a-z]:[\\/]/i.test(s) || /^\\\\[^\\/]/.test(s)

export const isMarkdown = (p: string, platform: Platform = process.platform) => MARKDOWN_EXT.includes(pathOf(platform).extname(p).slice(1).toLowerCase())

const decode = (s: string) => {
  try {
    return decodeURIComponent(s)
  } catch {
    return s
  }
}

/** Folder that `typora-root-url` stands for, or null (none, or a web address). */
function rootDir(rootUrl: string | null, docDir: string | null, platform: Platform): string | null {
  if (!rootUrl) return null
  const P = pathOf(platform)
  const win = platform === 'win32'
  if (win && winAbsolute(rootUrl)) return P.normalize(rootUrl)
  if (/^file:/i.test(rootUrl)) return fileURLToPath(rootUrl, { windows: win })
  if (SCHEME.test(rootUrl)) return null
  if (P.isAbsolute(rootUrl)) return win && docDir ? P.resolve(P.parse(docDir).root, rootUrl) : rootUrl
  return docDir ? P.resolve(docDir, rootUrl) : null
}

export function resolveLink(href: string, docPath: string | null, rootUrl: string | null = null, fs: Fs = realFs, platform: Platform = process.platform): LinkTarget {
  const P = pathOf(platform)
  const win = platform === 'win32'
  href = href.trim()
  if (href.startsWith('#')) return { kind: 'anchor', anchor: decode(href.slice(1)) }
  if (href.startsWith('//')) return { kind: 'external', url: 'https:' + href }
  if (SCHEME.test(href) && !/^file:/i.test(href) && !(win && winAbsolute(href))) return { kind: 'external', url: href }

  const hash = href.indexOf('#')
  const anchor = hash >= 0 ? decode(href.slice(hash + 1)) : ''
  let raw = hash >= 0 ? href.slice(0, hash) : href
  if (/^file:/i.test(raw)) {
    try {
      raw = fileURLToPath(raw, { windows: win })
    } catch {
      return { kind: 'error', message: t('errors.invalidAddress', { href }) }
    }
  } else raw = decode(raw)
  const slash = raw.endsWith('/') || (win && raw.endsWith('\\'))

  const docDir = docPath ? P.dirname(docPath) : null
  const root = rootDir(rootUrl, docDir, platform)
  // candidates in order; the last one is where a missing target would be created
  const bases: string[] = []
  if (P.isAbsolute(raw)) {
    // Windows: `/a.md` without a drive letter is on the document's drive
    const driveless = win && !/^[a-z]:|^[\\/]{2}/i.test(raw)
    bases.push(driveless && docDir ? P.resolve(P.parse(docDir).root, raw) : raw)
    if (root) bases.push(P.join(root, raw))
  } else {
    const base = root ?? docDir
    if (!base) return { kind: 'error', message: t('errors.relativeNeedsSave') }
    bases.push(P.resolve(base, raw))
  }

  const noExt = !slash && !P.extname(raw)
  for (const b of bases) {
    const path = P.resolve(b)
    if (fs.exists(path)) {
      const isDir = fs.isDir(path)
      return { kind: 'file', path, anchor, exists: true, isDir, markdown: !isDir && isMarkdown(path, platform) }
    }
    if (noExt)
      for (const e of TRY_EXT) if (fs.exists(path + e) && !fs.isDir(path + e)) return { kind: 'file', path: path + e, anchor, exists: true, isDir: false, markdown: true }
  }

  const target = P.resolve(bases[bases.length - 1])
  if (slash) return { kind: 'file', path: target, anchor, exists: false, isDir: true, markdown: false, create: 'folder' }
  if (noExt) return { kind: 'file', path: target + '.md', folder: target, anchor, exists: false, isDir: false, markdown: true, create: 'either' }
  const md = isMarkdown(target, platform)
  return { kind: 'file', path: target, anchor, exists: false, isDir: false, markdown: md, create: md ? 'file' : null }
}
