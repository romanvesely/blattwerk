// Pandoc: find it, build arguments for export and import, run it.
// The markdown goes in on stdin, so unsaved changes are exported too.

import { spawn } from 'node:child_process'
import { accessSync, constants, statSync } from 'node:fs'
import { basename, delimiter, extname, join } from 'node:path'
import type { ExportEntry } from './settings'
import { shellCall } from '../images/upload'
import { t } from '../../i18n'

export const PANDOC_MIN = [2, 0] as const

export class PandocMissing extends Error {
  constructor(readonly configured: string) {
    super(
      configured
        ? t('errors.pandocNotExecutable', { path: configured })
        : t('errors.pandocMissing'),
    )
    this.name = 'PandocMissing'
  }
}

const executable = (p: string) => {
  try {
    accessSync(p, constants.X_OK)
    return statSync(p).isFile()
  } catch {
    return false
  }
}

/** Configured path if executable, else `pandoc` (`pandoc.exe` on Windows) from PATH; null if neither. */
export function findPandoc(configured: string, path = process.env.PATH ?? '', platform: NodeJS.Platform = process.platform): string | null {
  if (configured) return executable(configured) ? configured : null
  for (const dir of path.split(delimiter)) {
    if (!dir) continue
    const p = join(dir, platform === 'win32' ? 'pandoc.exe' : 'pandoc')
    if (executable(p)) return p
  }
  return null
}

/** Finds pandoc or throws PandocMissing. */
export function requirePandoc(configured: string): string {
  const bin = findPandoc(configured)
  if (!bin) throw new PandocMissing(configured)
  return bin
}

/** Splits extra arguments like a shell would for plain words and quotes (no expansion). */
export function splitArgs(s: string): string[] {
  const out: string[] = []
  let cur = ''
  let has = false
  let q: string | null = null
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    if (q) {
      if (c === q) q = null
      else if (c === '\\' && q === '"' && i + 1 < s.length) cur += s[++i]
      else cur += c
    } else if (c === '"' || c === "'") {
      q = c
      has = true
    } else if (c === '\\' && i + 1 < s.length) {
      cur += s[++i]
      has = true
    } else if (/\s/.test(c)) {
      if (has || cur) out.push(cur)
      cur = ''
      has = false
    } else cur += c
  }
  if (has || cur) out.push(cur)
  return out
}

export interface ExportArgsContext {
  output: string
  /** folder of the document (relative images); null for unsaved documents */
  resourcePath: string | null
  /** document has a title in its YAML (epub needs one) */
  hasTitle: boolean
  /** fallback title (file name) */
  title: string
}

const STANDALONE = new Set(['latex', 'rtf', 'html', 'html5', 'html4', 'context', 'opendocument', 'texinfo', 'man', 'ms'])

export function exportArgs(e: ExportEntry, ctx: ExportArgsContext): string[] {
  const fmt = e.format || 'html5'
  // pandoc markdown reads YAML, footnotes, TeX math, pipe tables, strikeout, sub/sup like the editor
  const args = ['-f', 'markdown']
  if (fmt === 'pdf') {
    // pandoc writes PDF through LaTeX (or the chosen engine); -t stays implicit from the .pdf name
    if (e.pdfEngine) args.push(`--pdf-engine=${e.pdfEngine}`)
  } else {
    args.push('-t', fmt === 'epub' ? 'epub3' : fmt)
  }
  if (STANDALONE.has(fmt)) args.push('-s')
  if ((fmt === 'docx' || fmt === 'odt') && e.referenceDoc) args.push(`--reference-doc=${e.referenceDoc}`)
  if (fmt === 'epub') {
    if (e.css) args.push(`--css=${e.css}`)
    if (e.chapterLevel) args.push(`--epub-chapter-level=${e.chapterLevel}`)
    if (e.cover) args.push(`--epub-cover-image=${e.cover}`)
    if (!ctx.hasTitle) args.push(`--metadata=title:${ctx.title}`)
  }
  if (e.template) args.push(`--template=${e.template}`)
  if (ctx.resourcePath) args.push(`--resource-path=${ctx.resourcePath}`)
  if (e.extraArgs) args.push(...splitArgs(e.extraArgs))
  args.push('-o', ctx.output)
  return args
}

/** Import readers by file extension. */
export const IMPORT_FORMATS: Record<string, string> = {
  docx: 'docx',
  latex: 'latex',
  tex: 'latex',
  ltx: 'latex',
  rst: 'rst',
  org: 'org',
  wiki: 'mediawiki',
  mediawiki: 'mediawiki',
  dokuwiki: 'dokuwiki',
  textile: 'textile',
  opml: 'opml',
  epub: 'epub',
  rtf: 'rtf',
}

export function importFormat(file: string): string | null {
  return IMPORT_FORMATS[extname(file).slice(1).toLowerCase()] ?? null
}

/** Arguments to turn `input` into markdown on stdout; media (docx/epub images) go to <name>.assets next to it. */
export function importArgs(input: string): string[] {
  const from = importFormat(input)
  if (!from) throw new Error(t('errors.formatUnsupported', { name: basename(input) }))
  const name = basename(input, extname(input))
  const args = ['-f', from, '-t', 'markdown-simple_tables-multiline_tables-grid_tables+pipe_tables', '--wrap=none']
  if (from === 'docx' || from === 'epub' || from === 'odt') args.push(`--extract-media=${name}.assets`)
  args.push(input)
  return args
}

export interface RunResult {
  code: number
  stdout: string
  stderr: string
}

/** Runs a program, optionally with stdin text. `verbatim`: arguments go to the program as given (Windows). */
export function run(bin: string, args: string[], opts: { input?: string; cwd?: string; shell?: boolean; env?: NodeJS.ProcessEnv; verbatim?: boolean } = {}): Promise<RunResult> {
  return new Promise((done, fail) => {
    const p = spawn(bin, args, { cwd: opts.cwd, shell: opts.shell, env: opts.env ?? process.env, windowsVerbatimArguments: opts.verbatim, windowsHide: true })
    let stdout = ''
    let stderr = ''
    p.stdout.on('data', (d) => (stdout += d))
    p.stderr.on('data', (d) => (stderr += d))
    p.on('error', fail)
    p.on('close', (code) => done({ code: code ?? -1, stdout, stderr }))
    p.stdin.on('error', () => {})
    p.stdin.end(opts.input ?? '')
  })
}

/** Runs a command line through the system's shell (/bin/sh, cmd.exe on Windows). */
export function runCommand(command: string, opts: { input?: string; cwd?: string } = {}): Promise<RunResult> {
  const sh = shellCall(command)
  return run(sh.file, sh.args, { ...opts, verbatim: sh.verbatim })
}

/** Major/minor version from `pandoc --version`; throws if older than 2.0. */
export async function checkVersion(bin: string): Promise<string> {
  const r = await run(bin, ['--version'])
  const m = /pandoc(?:\.exe)?\s+(\d+)\.(\d+)/i.exec(r.stdout)
  if (r.code !== 0 || !m) throw new Error(t('errors.pandocOdd', { path: bin }))
  const [maj, min] = [Number(m[1]), Number(m[2])]
  if (maj < PANDOC_MIN[0] || (maj === PANDOC_MIN[0] && min < PANDOC_MIN[1])) {
    throw new Error(t('errors.pandocTooOld', { version: `${maj}.${min}`, min: PANDOC_MIN.join('.') }))
  }
  return `${maj}.${min}`
}
