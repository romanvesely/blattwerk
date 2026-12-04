// Where an inserted image goes: global rule, separate switches for local and online
// images, `typora-copy-images-to` in the YAML header, unsaved documents. Pure, no Electron.

import { posix, win32 } from 'node:path'
import type { Prefs } from '../../prefs/schema'
import { t } from '../../i18n'

export type ImageSource = 'local' | 'online' | 'data'

export type Target =
  /** reference the image where it is */
  | { kind: 'keep'; notice?: string }
  /** copy (or download, or write) into this absolute folder; `auto`: create it without asking */
  | { kind: 'copy'; dir: string; auto: boolean }
  | { kind: 'upload' }
  /** the folder is relative to the document, which has no place yet */
  | { kind: 'needSave'; folder: string }

const RULE_FOLDER: Partial<Record<Prefs['image']['onInsert'], string>> = {
  folder: './',
  assets: './assets',
  'file-assets': './${filename}.assets',
}

const pathOf = (platform: NodeJS.Platform) => (platform === 'win32' ? win32 : posix)

/** File name without its extension. */
export const stem = (path: string, platform: NodeJS.Platform = process.platform) => {
  const name = pathOf(platform).basename(path)
  return name.replace(/\.[^.]*$/, '') || name
}

/**
 * Folder spec with ${filename} expanded, as an absolute path; null when the document is unsaved and
 * the spec relative. Windows also takes `C:\…` and backslashes.
 */
export function folderPath(spec: string, docPath: string | null, home = '', platform: NodeJS.Platform = process.platform): string | null {
  const P = pathOf(platform)
  let s = spec.trim()
  if (s.includes('${filename}')) {
    if (!docPath) return null
    s = s.split('${filename}').join(stem(docPath, platform))
  }
  if (s === '~' || s.startsWith('~/') || (platform === 'win32' && s.startsWith('~\\'))) s = home + s.slice(1)
  const trim = (p: string) => (p.length > P.parse(p).root.length ? p.replace(platform === 'win32' ? /[\\/]+$/ : /\/+$/, '') : p)
  if (P.isAbsolute(s)) {
    // Windows: `\notes` means the top of the document's drive
    if (platform === 'win32' && !/^[a-z]:|^[\\/]{2}/i.test(s)) return docPath ? trim(P.join(P.parse(docPath).root, s)) : null
    return trim(P.normalize(s))
  }
  if (!docPath) return null
  return trim(P.join(P.dirname(docPath), s))
}

export interface TargetInput {
  image: Prefs['image']
  /** `typora-copy-images-to` from the document's YAML header */
  yamlCopyTo: string | null
  docPath: string | null
  source: ImageSource
  /** folder for pasted image data when no rule names one */
  dataDir: string
  home?: string
  platform?: NodeJS.Platform
}

export function insertTarget(input: TargetInput): Target {
  const p = input.image
  let spec: string | null = null
  let upload = false
  let fromYaml = false
  let notice: string | undefined
  const yaml = input.yamlCopyTo?.trim()
  if (yaml) {
    fromYaml = true
    if (yaml === 'upload') {
      if (p.uploadFromYaml) upload = true
      else notice = t('errors.yamlWantsUpload')
    } else spec = yaml
  } else if (p.onInsert === 'upload') upload = true
  else if (p.onInsert === 'custom') spec = p.customFolder.trim() || null
  else spec = RULE_FOLDER[p.onInsert] ?? null

  // the switches decide whether local and online images follow the rule; a YAML folder always takes local images
  const applies = input.source === 'data' || (input.source === 'local' ? p.applyToLocal || (fromYaml && !upload) : p.applyToOnline)
  if (!applies) return { kind: 'keep', notice }
  if (upload) return { kind: 'upload' }
  if (!spec) return input.source === 'data' ? { kind: 'copy', dir: input.dataDir, auto: true } : { kind: 'keep', notice }
  const dir = folderPath(spec, input.docPath, input.home, input.platform)
  if (!dir) return { kind: 'needSave', folder: spec }
  return { kind: 'copy', dir, auto: !fromYaml && p.onInsert !== 'custom' }
}

/** Name for pasted image data: image-YYYYMMDD-HHMMSS.<ext> (prefix by language). */
export function dataFileName(mime: string, now = new Date()): string {
  const ext = { 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp', 'image/svg+xml': 'svg', 'image/bmp': 'bmp' }[mime] ?? 'png'
  const p = (n: number) => String(n).padStart(2, '0')
  return `${t('files.imagePrefix')}-${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}-${p(now.getHours())}${p(now.getMinutes())}${p(now.getSeconds())}.${ext}`
}

/** `name` or `name-2`, `name-3` … so that `taken` says no. */
export function freeName(name: string, taken: (n: string) => boolean): string {
  if (!taken(name)) return name
  const dot = name.lastIndexOf('.')
  const base = dot > 0 ? name.slice(0, dot) : name
  const ext = dot > 0 ? name.slice(dot) : ''
  for (let i = 2; ; i++) if (!taken(`${base}-${i}${ext}`)) return `${base}-${i}${ext}`
}

/** File name for a downloaded image: last path segment of the URL, else a data name. */
export function urlFileName(url: string, mime: string | null): string {
  try {
    const seg = decodeURIComponent(new URL(url).pathname.split('/').pop() ?? '')
    const clean = seg.replace(/[\\/:*?"<>|\x00-\x1f]/g, '_')
    if (clean && /\.[a-z0-9]{2,5}$/i.test(clean)) return clean
    if (clean) return clean + '.' + (dataFileName(mime ?? '').split('.').pop() ?? 'png')
  } catch {
    /* fall through */
  }
  return dataFileName(mime ?? '')
}
