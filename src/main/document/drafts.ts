// Drafts of unsaved documents: drafts/ in the settings folder, {datum}-{name}.md.
// A window writes its draft while it has unsaved changes; saving or closing cleanly removes it.
// What stays after a crash or after "Don't Save" can be opened again from the preferences.

import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { basename, extname, join } from 'node:path'
import { t } from '../../i18n'

export interface DraftInfo {
  file: string
  name: string
  /** modification time (ms) */
  time: number
  size: number
  /** first non-empty line */
  preview: string
}

const pad = (n: number) => String(n).padStart(2, '0')

/** "2026-12-03_14-05-09" */
export function draftStamp(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`
}

/** File name of a draft: date, then the document name without extension (or "Untitled"). */
export function draftName(d: Date, docPath: string | null): string {
  const stem = docPath ? basename(docPath, extname(docPath)) : t('files.untitled')
  return `${draftStamp(d)}-${stem.replace(/[/\\\0]/g, '_') || t('files.untitled')}.md`
}

export class Drafts {
  constructor(readonly dir: string) {}

  /** Writes atomically; returns the path. */
  write(file: string, content: string): string {
    mkdirSync(this.dir, { recursive: true })
    const path = join(this.dir, file)
    const tmp = path + '.tmp'
    writeFileSync(tmp, content)
    renameSync(tmp, path)
    return path
  }

  remove(file: string) {
    if (file.includes('/') || file.includes('\0')) return
    rmSync(join(this.dir, file), { force: true })
  }

  read(file: string): string {
    if (file.includes('/') || file.includes('\0')) throw new Error('invalid draft name')
    return readFileSync(join(this.dir, file), 'utf8')
  }

  /** Newest first. */
  list(): DraftInfo[] {
    if (!existsSync(this.dir)) return []
    return readdirSync(this.dir)
      .filter((f) => f.endsWith('.md'))
      .map((f) => {
        const p = join(this.dir, f)
        const s = statSync(p)
        const text = readFileSync(p, 'utf8')
        const m = /^(\d{4}-\d\d-\d\d_\d\d-\d\d-\d\d)-(.*)\.md$/.exec(f)
        return {
          file: f,
          name: m ? m[2] : f.slice(0, -3),
          time: s.mtimeMs,
          size: s.size,
          preview: (text.split(/\r?\n/).find((l) => l.trim()) ?? '').trim().slice(0, 120),
        }
      })
      .sort((a, b) => b.time - a.time)
  }
}
