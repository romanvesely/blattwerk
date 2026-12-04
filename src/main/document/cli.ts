// Command line: `blattwerk file.md`, `blattwerk folder`, `blattwerk .`,
// `--new` (an empty window) and `--reopen-file` (the file closed last).
// A file that does not exist yet opens empty and is created on the first save.
// Other switches (Chromium flags, --theme=…, --color-mode=…) are left to their owners.

import { posix, win32 } from 'node:path'

export interface CliPlan {
  files: string[]
  folders: string[]
  newWindow: boolean
  reopen: boolean
}

/**
 * `args`: the arguments after the program (and after the script when run unpackaged).
 * Windows paths (`C:\notes\a.md`, `..\a.md`) resolve with Windows rules.
 */
export function parseCli(args: string[], cwd: string, isDir: (p: string) => boolean, platform: NodeJS.Platform = process.platform): CliPlan {
  const { resolve } = platform === 'win32' ? win32 : posix
  const plan: CliPlan = { files: [], folders: [], newWindow: false, reopen: false }
  for (const a of args) {
    if (a === '--new') plan.newWindow = true
    else if (a === '--reopen-file') plan.reopen = true
    else if (a.startsWith('-') || a.endsWith('main.cjs')) continue
    else {
      const p = resolve(cwd, a)
      if (isDir(p)) plan.folders.push(p)
      else plan.files.push(p)
    }
  }
  return plan
}

/** Nothing asked for: the startup setting decides. */
export const cliEmpty = (p: CliPlan) => !p.files.length && !p.folders.length && !p.newWindow && !p.reopen
