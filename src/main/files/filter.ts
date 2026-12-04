// Which files and folders the sidebar shows.

import type { FileFilter } from './types'

export const MARKDOWN_EXT = ['md', 'markdown', 'mdown', 'mkd', 'mkdn', 'mdwn', 'mdtxt', 'mdtext', 'txt', 'text']

/** Folders never listed: too big and never documents. */
export const ALWAYS_SKIPPED = new Set(['node_modules', '.git'])

export const defaultFilter: FileFilter = { showHidden: false, allFiles: false, glob: '' }

/** Glob to RegExp: `**` any depth, `*` and `?` within a segment, `{a,b}` alternatives, `[…]` classes. */
export function globToRegExp(glob: string): RegExp {
  let re = ''
  let depth = 0
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i]
    if (c === '*') {
      if (glob[i + 1] === '*') {
        i++
        if (glob[i + 1] === '/') {
          i++
          re += '(?:.*/)?'
        } else re += '.*'
      } else re += '[^/]*'
    } else if (c === '?') re += '[^/]'
    else if (c === '{') {
      depth++
      re += '(?:'
    } else if (c === '}' && depth) {
      depth--
      re += ')'
    } else if (c === ',' && depth) re += '|'
    else if (c === '[') {
      const end = glob.indexOf(']', i + 1)
      if (end < 0) re += '\\['
      else {
        re += '[' + glob.slice(i + 1, end).replace(/^!/, '^').replace(/\\/g, '\\\\') + ']'
        i = end
      }
    } else re += c.replace(/[.+^$()|\\\]]/g, '\\$&')
  }
  return new RegExp('^' + re + '$', 'i')
}

export interface CompiledGlobs {
  include: RegExp[]
  exclude: RegExp[]
}

/** Split "a, b !c" into include and exclude patterns. A pattern without "/" matches the base name. */
export function compileGlobs(src: string): CompiledGlobs {
  const out: CompiledGlobs = { include: [], exclude: [] }
  for (const raw of src.split(/[,\s]+/).filter(Boolean)) {
    const neg = raw.startsWith('!')
    const pat = neg ? raw.slice(1) : raw
    if (!pat) continue
    ;(neg ? out.exclude : out.include).push(globToRegExp(pat.includes('/') ? pat : '**/' + pat))
  }
  return out
}

/**
 * Should a file or folder at `rel` (relative path with "/") be listed?
 * Folders are always listed unless hidden, skipped or excluded; files must match the type filter
 * or an include pattern.
 */
export function makeFilter(f: FileFilter): (rel: string, isDir: boolean) => boolean {
  const globs = compileGlobs(f.glob)
  return (rel, isDir) => {
    const name = rel.slice(rel.lastIndexOf('/') + 1)
    if (!f.showHidden && name.startsWith('.')) return false
    if (isDir && ALWAYS_SKIPPED.has(name)) return false
    if (globs.exclude.some((r) => r.test(rel))) return false
    if (isDir) return true
    if (f.allFiles) return true
    if (globs.include.some((r) => r.test(rel))) return true
    const dot = name.lastIndexOf('.')
    return dot > 0 && MARKDOWN_EXT.includes(name.slice(dot + 1).toLowerCase())
  }
}
