// @vitest-environment jsdom
// 500 files from scripts/large-folder.py, outside the repo and not under /tmp: reading plus rendering the list stays under 500 ms.
import { describe, it, expect, beforeAll } from 'vitest'
import { existsSync, mkdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { homedir } from 'node:os'
import { listFolder } from '../src/main/files/folder'
import { FilesView, type FilesHost } from '../src/renderer/sidebar/files-view'

const dir = join(homedir(), '.cache/blattwerk-test/large-folder')

beforeAll(() => {
  if (existsSync(dir)) return
  mkdirSync(dir, { recursive: true })
  execFileSync('python3', [join(__dirname, '../scripts/large-folder.py'), dir])
})

const host = new Proxy({}, { get: () => () => {} }) as FilesHost

describe('500 files', () => {
  it('loading and showing the list takes under 500 ms', async () => {
    const t0 = performance.now()
    const l = await listFolder(dir, { showHidden: false, allFiles: false, glob: '' })
    const read = performance.now() - t0
    const view = new FilesView(host)
    view.sort = { key: 'natural', desc: false, foldersFirst: true }
    view.mode = 'list'
    document.body.append(view.el)
    view.setListing(l)
    const total = performance.now() - t0
    console.log(`500 files: reading ${read.toFixed(0)} ms, total with the list ${total.toFixed(0)} ms`)
    expect(l.entries.filter((e) => !e.isDir).length).toBeGreaterThanOrEqual(500)
    expect(view.listChildren.querySelectorAll('.file-list-item').length).toBeGreaterThanOrEqual(500)
    expect(view.listChildren.querySelector('.file-list-item-summary')!.textContent).not.toBe('')
    expect(total).toBeLessThan(500)
  })
})
