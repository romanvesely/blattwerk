// Search across the files of the opened folder with ripgrep.

import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import path, { dirname, join } from 'node:path'
import type { FileFilter, SearchFileResult, SearchOptions, SearchResult } from './types'
import { MARKDOWN_EXT, ALWAYS_SKIPPED, compileGlobs } from './filter'
import { t } from '../../i18n'

/** The ripgrep executable of the @vscode/ripgrep platform package in a node_modules folder, or
 * null. In the packaged app it lies next to the asar archive (asarUnpack in electron-builder.yml). */
export function bundledRg(nodeModules: string, platform: string = process.platform, arch: string = process.arch): string | null {
  const exe = join(nodeModules, '@vscode', `ripgrep-${platform}-${arch}`, 'bin', platform === 'win32' ? 'rg.exe' : 'rg')
  const file = exe.replace(/([\\/]app\.asar)([\\/])/, '$1.unpacked$2')
  return existsSync(file) ? file : null
}

let bundled: string | null | undefined
/** Looks in node_modules of the app's root folder: the nearest one above this file with a package.json. */
function findBundledRg(): string | null {
  if (bundled === undefined) {
    let dir = __dirname
    while (!existsSync(join(dir, 'package.json')) && dirname(dir) !== dir) dir = dirname(dir)
    bundled = bundledRg(join(dir, 'node_modules'))
  }
  return bundled
}

/** BLATTWERK_RG, else the bundled ripgrep, else rg from the PATH. */
export const rgPath = () => process.env.BLATTWERK_RG || findBundledRg() || 'rg'
const MAX_HITS = 2000

export function rgArgs(o: SearchOptions, f: FileFilter): string[] {
  const args = ['--json', '--no-ignore', '--max-columns', '500', '--max-filesize', '10M']
  args.push(o.caseSensitive ? '--case-sensitive' : '--ignore-case')
  if (o.wholeWord) args.push('--word-regexp')
  if (!o.regex) args.push('--fixed-strings')
  if (f.showHidden) args.push('--hidden')
  for (const d of ALWAYS_SKIPPED) args.push('-g', `!${d}`)
  if (!f.allFiles) {
    for (const ext of MARKDOWN_EXT) args.push('-g', `*.${ext}`)
    for (const g of f.glob.split(/[,\s]+/).filter((x) => x && !x.startsWith('!'))) args.push('-g', g)
  }
  for (const g of f.glob.split(/[,\s]+/).filter((x) => x.startsWith('!') && x.length > 1)) args.push('-g', g)
  args.push('-e', o.query, '--', '.')
  return args
}

/**
 * A hit's file from ripgrep's path (`./sub/a.md`, on Windows `.\sub\a.md`): `rel` with `/` for
 * the filters and the list, `path` in the system's own form like the paths in the file tree.
 */
export function hitFile(root: string, hit: string, p: typeof path.posix = path): { rel: string; path: string } {
  const native = p.normalize(hit)
  return { rel: native.split(p.sep).join('/'), path: p.join(root, native) }
}

/** Byte offsets in a UTF-8 line to UTF-16 offsets. */
function toUtf16(line: string, bytes: number): number {
  return Buffer.from(line, 'utf8').subarray(0, bytes).toString('utf8').length
}

export function searchFolder(root: string, o: SearchOptions, f: FileFilter): Promise<SearchResult> {
  return new Promise((resolve) => {
    if (!o.query) return resolve({ files: [], total: 0, truncated: false })
    const globs = compileGlobs(f.glob)
    const byPath = new Map<string, SearchFileResult>()
    let total = 0
    let truncated = false
    let buf = ''
    let err = ''
    const rg = spawn(rgPath(), rgArgs(o, f), { cwd: root })
    rg.on('error', () => resolve({ files: [], total: 0, truncated: false, error: t('errors.ripgrepMissing') }))
    rg.stderr.on('data', (d) => (err += d))
    rg.stdout.on('data', (chunk) => {
      buf += chunk
      let nl
      while ((nl = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, nl)
        buf = buf.slice(nl + 1)
        if (truncated) continue
        let msg
        try {
          msg = JSON.parse(line)
        } catch {
          continue
        }
        if (msg.type !== 'match' || !msg.data.path?.text || msg.data.lines?.text == null) continue
        const { rel, path: full } = hitFile(root, msg.data.path.text)
        if (globs.exclude.some((r) => r.test(rel))) continue
        const text: string = msg.data.lines.text.replace(/\r?\n$/, '')
        let file = byPath.get(rel)
        if (!file) byPath.set(rel, (file = { path: full, rel, hits: [] }))
        file.hits.push({
          line: msg.data.line_number,
          text,
          ranges: msg.data.submatches.map((s: { start: number; end: number }) => [toUtf16(text, s.start), toUtf16(text, s.end)]),
        })
        total += msg.data.submatches.length
        if (total >= MAX_HITS) {
          truncated = true
          rg.kill()
        }
      }
    })
    rg.on('close', (code) => {
      const files = [...byPath.values()].sort((a, b) => a.rel.localeCompare(b.rel, undefined, { numeric: true }))
      // exit code 1 = no match; 2 = error (but partial results may exist)
      const error = code === 2 && !files.length && !truncated ? err.split('\n')[0] || t('errors.searchFailed') : undefined
      resolve({ files, total, truncated, error })
    })
  })
}
