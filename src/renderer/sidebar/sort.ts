// Ordering of files and folders in list and tree.

import type { FileEntry, SortOrder } from '../../main/files/types'

const natural = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })
const alpha = new Intl.Collator(undefined, { numeric: false, sensitivity: 'base' })

export const defaultSort: SortOrder = { key: 'natural', desc: false, foldersFirst: true }

export function compareEntries(o: SortOrder): (a: FileEntry, b: FileEntry) => number {
  const byName = o.key === 'alpha' ? alpha.compare : natural.compare
  return (a, b) => {
    if (o.foldersFirst && a.isDir !== b.isDir) return a.isDir ? -1 : 1
    let r = 0
    if (o.key === 'mtime') r = a.mtime - b.mtime
    else if (o.key === 'ctime') r = a.ctime - b.ctime
    if (r === 0) r = byName(a.name, b.name)
    // plain code-unit order as last resort keeps the order stable for names equal to the collator
    if (r === 0) r = a.name < b.name ? -1 : a.name > b.name ? 1 : 0
    return o.desc ? -r : r
  }
}

export function sortEntries(list: FileEntry[], o: SortOrder): FileEntry[] {
  return [...list].sort(compareEntries(o))
}
