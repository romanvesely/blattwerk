// Reads an opened folder: all listed entries with dates, markdown files with title and excerpt.

import { readdir, stat, open } from 'node:fs/promises'
import { join } from 'node:path'
import type { FileEntry, FileFilter, FolderListing } from './types'
import { makeFilter, MARKDOWN_EXT } from './filter'
import { plain } from './plain'

export const ENTRY_LIMIT = 20000
const HEAD_BYTES = 2048

interface Summary {
  mtime: number
  title: string
  excerpt: string
}
const summaryCache = new Map<string, Summary>()

/** Title (first heading, else first text line) and a plain excerpt from the start of a markdown text. */
export function summarize(head: string): { title: string; excerpt: string } {
  let body = head.replace(/^﻿/, '')
  const fm = /^---\r?\n[\s\S]*?\r?\n(?:---|\.\.\.)\r?\n/.exec(body)
  if (fm) body = body.slice(fm[0].length)
  const lines = body.split(/\r?\n/)
  let title = ''
  const rest: string[] = []
  let inFence = false
  for (const raw of lines) {
    const line = raw.trim()
    if (/^(```|~~~)/.test(line)) {
      inFence = !inFence
      continue
    }
    if (inFence || !line) continue
    const h = /^#{1,6}\s+(.*?)\s*#*\s*$/.exec(line)
    if (h && !title) {
      title = plain(h[1])
      continue
    }
    if (/^(\|?\s*:?-{3,}|[-*_]{3,}\s*$)/.test(line)) continue
    rest.push(plain(line.replace(/^(#{1,6}|>|[-*+]|\d+[.)])\s+/, '').replace(/^\[[ xX]\]\s+/, '')))
    if (rest.join(' ').length > 200) break
  }
  if (!title && rest.length) title = rest.shift()!
  return { title, excerpt: rest.join(' ').slice(0, 200) }
}

export const isMarkdown = (name: string) => {
  const dot = name.lastIndexOf('.')
  return dot > 0 && MARKDOWN_EXT.includes(name.slice(dot + 1).toLowerCase())
}

async function readHead(path: string): Promise<string> {
  const fh = await open(path, 'r')
  try {
    const buf = Buffer.alloc(HEAD_BYTES)
    const { bytesRead } = await fh.read(buf, 0, HEAD_BYTES, 0)
    return buf.subarray(0, bytesRead).toString('utf8')
  } finally {
    await fh.close()
  }
}

async function withSummary(e: FileEntry): Promise<void> {
  const c = summaryCache.get(e.path)
  if (c && c.mtime === e.mtime) {
    e.title = c.title
    e.excerpt = c.excerpt
    return
  }
  try {
    const s = summarize(await readHead(e.path))
    summaryCache.set(e.path, { mtime: e.mtime, ...s })
    e.title = s.title
    e.excerpt = s.excerpt
  } catch {
    // unreadable: name only
  }
}

/** Run `fn` over `items` with at most `n` running at once. */
async function pool<T>(items: T[], n: number, fn: (t: T) => Promise<void>) {
  let i = 0
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) await fn(items[i++])
  }))
}

export async function listFolder(root: string, filter: FileFilter): Promise<FolderListing> {
  const t0 = performance.now()
  const keep = makeFilter(filter)
  const entries: FileEntry[] = []
  let truncated = false
  const dirs = ['']
  while (dirs.length && !truncated) {
    const relDir = dirs.shift()!
    let items
    try {
      items = await readdir(join(root, relDir), { withFileTypes: true })
    } catch {
      continue
    }
    const found: FileEntry[] = []
    for (const d of items) {
      const rel = relDir ? relDir + '/' + d.name : d.name
      let isDir = d.isDirectory()
      if (d.isSymbolicLink()) continue
      if (!isDir && !d.isFile()) continue
      if (!keep(rel, isDir)) continue
      found.push({ path: join(root, rel), rel, name: d.name, isDir, mtime: 0, ctime: 0 })
      if (isDir) dirs.push(rel)
    }
    if (entries.length + found.length > ENTRY_LIMIT) {
      found.length = ENTRY_LIMIT - entries.length
      truncated = true
    }
    entries.push(...found)
  }
  await pool(entries, 32, async (e) => {
    try {
      const s = await stat(e.path)
      e.mtime = s.mtimeMs
      e.ctime = s.birthtimeMs || s.ctimeMs
    } catch {
      return
    }
    if (!e.isDir && isMarkdown(e.name)) await withSummary(e)
  })
  return { root, entries, truncated, ms: performance.now() - t0 }
}
