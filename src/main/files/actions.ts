// File actions from the sidebar, with undo of the last one.

import { existsSync } from 'node:fs'
import { mkdir, rename, rm, writeFile, readdir, readFile, stat } from 'node:fs/promises'
import { basename, dirname, extname, join, posix, sep } from 'node:path'
import { homedir } from 'node:os'
import type { ActionResult, FileAction } from './types'
import { t } from '../../i18n'

export interface ActionDeps {
  /** move to the desktop trash (Electron: shell.trashItem) */
  trash(path: string): Promise<void>
  /** freedesktop trash folder holding files/ and info/; null: deleting cannot be undone here */
  trashDir(): string | null
}

/**
 * The freedesktop trash in the home folder (Linux). macOS and Windows keep their trash in their
 * own way: there blattwerk only moves files into it and offers no undo.
 */
export function homeTrashDir(platform: NodeJS.Platform = process.platform, env: Record<string, string | undefined> = process.env, home = homedir()): string | null {
  if (platform === 'darwin' || platform === 'win32') return null
  return posix.join(env.XDG_DATA_HOME || posix.join(home, '.local/share'), 'Trash')
}

interface UndoStep {
  label: string
  run(): Promise<void>
}

/** First free name in `dir`: "name.ext", "name 2.ext", … */
export function freeName(dir: string, name: string): string {
  if (!existsSync(join(dir, name))) return name
  const ext = extname(name)
  const stem = name.slice(0, name.length - ext.length)
  for (let n = 2; ; n++) {
    const cand = `${stem} ${n}${ext}`
    if (!existsSync(join(dir, cand))) return cand
  }
}

function badName(name: string, platform: NodeJS.Platform) {
  return !name || name === '.' || name === '..' || name.includes('/') || name.includes('\0') || (platform === 'win32' && /[\\:*?"<>|]/.test(name))
}

/** Find the newest trash entry for `orig` and move it back. */
export async function restoreFromTrash(trashDir: string, orig: string): Promise<void> {
  const infoDir = join(trashDir, 'info')
  let best: { name: string; date: string } | null = null
  for (const f of await readdir(infoDir).catch(() => [] as string[])) {
    if (!f.endsWith('.trashinfo')) continue
    const txt = await readFile(join(infoDir, f), 'utf8').catch(() => '')
    const path = /^Path=(.*)$/m.exec(txt)?.[1]
    const date = /^DeletionDate=(.*)$/m.exec(txt)?.[1] ?? ''
    if (!path) continue
    let decoded: string
    try {
      decoded = decodeURIComponent(path)
    } catch {
      continue
    }
    if (decoded !== orig) continue
    if (!best || date >= best.date) best = { name: f.slice(0, -'.trashinfo'.length), date }
  }
  if (!best) throw new Error(t('errors.notInTrash'))
  if (existsSync(orig)) throw new Error(t('errors.oldPlaceTaken'))
  await mkdir(dirname(orig), { recursive: true })
  await rename(join(trashDir, 'files', best.name), orig)
  await rm(join(infoDir, best.name + '.trashinfo'), { force: true })
}

export class FileActions {
  private last: UndoStep | null = null
  constructor(
    private deps: ActionDeps,
    private platform: NodeJS.Platform = process.platform,
  ) {}

  get undoLabel() {
    return this.last?.label ?? null
  }

  async run(a: FileAction): Promise<ActionResult> {
    try {
      const path = await this.apply(a)
      return { ok: true, path, undoLabel: this.undoLabel }
    } catch (e) {
      return { ok: false, error: (e as Error).message, undoLabel: this.undoLabel }
    }
  }

  async undo(): Promise<ActionResult> {
    const step = this.last
    if (!step) return { ok: false, error: t('errors.nothingToUndo'), undoLabel: null }
    try {
      await step.run()
      this.last = null
      return { ok: true, undoLabel: null }
    } catch (e) {
      return { ok: false, error: (e as Error).message, undoLabel: this.undoLabel }
    }
  }

  private async apply(a: FileAction): Promise<string | undefined> {
    switch (a.kind) {
      case 'newFile':
      case 'newFolder': {
        const isFile = a.kind === 'newFile'
        const wanted = a.name ?? (isFile ? `${t('files.untitled')}.md` : t('files.newFolder'))
        if (badName(wanted, this.platform)) throw new Error(t('errors.invalidName'))
        const target = join(a.dir, freeName(a.dir, wanted))
        if (isFile) await writeFile(target, '', { flag: 'wx' })
        else await mkdir(target)
        this.last = {
          label: isFile ? t('files.undo.newFile') : t('files.undo.newFolder'),
          run: async () => {
            // untouched: remove it, otherwise keep the content safe in the trash
            const s = await stat(target)
            const empty = isFile ? s.size === 0 : (await readdir(target)).length === 0
            if (empty) await rm(target, { recursive: true })
            else await this.deps.trash(target)
          },
        }
        return target
      }
      case 'rename':
      case 'move': {
        const from = a.path
        const to = a.kind === 'rename' ? join(dirname(from), a.name) : join(a.dir, basename(from))
        if (a.kind === 'rename' && badName(a.name, this.platform)) throw new Error(t('errors.invalidName'))
        if (to === from) return to
        if (a.kind === 'move' && (a.dir + sep).startsWith(from + sep)) throw new Error(t('errors.folderIntoItself'))
        if (existsSync(to) && to.toLowerCase() !== from.toLowerCase()) throw new Error(t('errors.existsThereShort', { name: basename(to) }))
        await rename(from, to)
        this.last = {
          label: a.kind === 'rename' ? t('files.undo.rename') : t('files.undo.move'),
          run: async () => {
            if (existsSync(from)) throw new Error(t('errors.existsAgain', { name: basename(from) }))
            await rename(to, from)
          },
        }
        return to
      }
      case 'trash': {
        const p = a.path
        await this.deps.trash(p)
        const dir = this.deps.trashDir()
        this.last = dir ? { label: t('files.undo.trash'), run: () => restoreFromTrash(dir, p) } : null
        return undefined
      }
    }
  }
}
