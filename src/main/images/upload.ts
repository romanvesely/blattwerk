// Image upload through an external command: the image paths are passed as arguments,
// the last N non-empty lines of stdout are the N URLs. Templates for PicGo-Core, PicList and Upgit
// only fill in the command; no installer. The command runs through the system's shell: /bin/sh on
// Linux and macOS, cmd.exe on Windows (so npm's .cmd launchers such as picgo.cmd are found).

import { spawn } from 'node:child_process'
import { posix, win32 } from 'node:path'
import type { Prefs } from '../../prefs/schema'
import { t } from '../../i18n'

/** Quoting of one argument for the shell of `platform`. */
export function shq(s: string, platform: NodeJS.Platform = process.platform): string {
  // cmd.exe has no single quotes; a Windows path cannot contain a double quote
  if (platform === 'win32') return `"${s.replace(/"/g, '\\"')}"`
  return `'${s.replace(/'/g, `'\\''`)}'`
}

/** Command line without the image paths; null when no uploader is set. */
export function uploaderCommand(p: Prefs['image'], doc: string | null, platform: NodeJS.Platform = process.platform): string | null {
  const q = (s: string) => shq(s, platform)
  const bin = (name: string) => q(p.uploaderPath.trim() || name)
  switch (p.uploader) {
    case 'picgo':
      return `${bin('picgo')} upload`
    case 'piclist':
      return `${bin('piclist')} upload`
    case 'upgit':
      return bin('upgit')
    case 'command': {
      const c = p.uploaderCommand.trim()
      if (!c) return null
      // ${filepath} / ${filename}: the current document (quoted), empty when unsaved
      const name = doc ? (platform === 'win32' ? win32 : posix).basename(doc) : ''
      return c
        .split('${filepath}').join(q(doc ?? ''))
        .split('${filename}').join(q(name))
    }
    default:
      return null
  }
}

export const fullCommand = (cmd: string, files: string[], platform: NodeJS.Platform = process.platform) =>
  [cmd, ...files.map((f) => shq(f, platform))].join(' ')

export interface ShellCall {
  file: string
  args: string[]
  /** pass the arguments to the program exactly as given (cmd.exe parses its own line) */
  verbatim: boolean
}

/** How to run a command line on `platform`. `comspec`: %ComSpec% (Windows). */
export function shellCall(command: string, platform: NodeJS.Platform = process.platform, comspec = process.env.ComSpec): ShellCall {
  // /d: no AutoRun commands, /s /c "…": the outer quotes go, everything inside stays as typed
  if (platform === 'win32') return { file: comspec || 'cmd.exe', args: ['/d', '/s', '/c', `"${command}"`], verbatim: true }
  return { file: '/bin/sh', args: ['-c', command], verbatim: false }
}

/** The last `n` non-empty lines of stdout, if all of them are URLs. */
export function parseUploadOutput(stdout: string, n: number): string[] | null {
  const lines = stdout
    .split(/\r?\n/)
    .map((l) => l.replace(/\x1b\[[0-9;]*m/g, '').trim())
    .filter(Boolean)
  if (n <= 0 || lines.length < n) return null
  const urls = lines.slice(-n)
  return urls.every((u) => /^[a-z][a-z0-9+.-]*:\/\/\S+$/i.test(u)) ? urls : null
}

export interface UploadResult {
  ok: boolean
  urls: string[]
  command: string
  stdout: string
  stderr: string
  error?: string
}

export function runUpload(cmd: string, files: string[], timeoutMs = 120_000): Promise<UploadResult> {
  const command = fullCommand(cmd, files)
  const sh = shellCall(command)
  return new Promise((done) => {
    const child = spawn(sh.file, sh.args, { stdio: ['ignore', 'pipe', 'pipe'], windowsVerbatimArguments: sh.verbatim, windowsHide: true })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (d) => (stdout += d))
    child.stderr.on('data', (d) => (stderr += d))
    const timer = setTimeout(() => child.kill(), timeoutMs)
    child.on('error', (e) => {
      clearTimeout(timer)
      done({ ok: false, urls: [], command, stdout, stderr, error: e.message })
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      const urls = parseUploadOutput(stdout, files.length)
      if (urls) done({ ok: true, urls, command, stdout, stderr })
      else
        done({
          ok: false, urls: [], command, stdout, stderr,
          error: code ? t('errors.commandExit', { code }) : t('errors.notEnoughUrls'),
        })
    })
  })
}
