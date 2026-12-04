import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, readFileSync, rmSync, renameSync, utimesSync } from 'node:fs'
import { join, basename, posix, win32 } from 'node:path'
import { homedir } from 'node:os'
import type { FileEntry, RecentItem } from '../src/main/files/types'
import { sortEntries } from '../src/renderer/sidebar/sort'
import { makeFilter, globToRegExp } from '../src/main/files/filter'
import { fuzzyMatch, rankPaths } from '../src/renderer/sidebar/fuzzy'
import { collectHeadings, buildTree, filterTree, currentIndex } from '../src/renderer/sidebar/outline'
import { summarize, listFolder } from '../src/main/files/folder'
import { FileActions } from '../src/main/files/actions'
import { parse } from '../src/editor/parse'
import { addRecent, clearRecent, orderRecent, RECENT_MAX } from '../src/main/files/settings'
import { bundledRg, hitFile, rgPath, searchFolder } from '../src/main/files/search'

const e = (name: string, mtime = 0, ctime = 0, isDir = false): FileEntry => ({ path: '/x/' + name, rel: name, name, isDir, mtime, ctime })
const names = (l: FileEntry[]) => l.map((x) => x.name)

describe('sort', () => {
  const list = [e('b10.md', 3, 1), e('b2.md', 1, 3), e('A.md', 2, 2), e('ordner', 0, 0, true)]
  it('natural: numbers by value, folders first', () => {
    expect(names(sortEntries(list, { key: 'natural', desc: false, foldersFirst: true }))).toEqual(['ordner', 'A.md', 'b2.md', 'b10.md'])
  })
  it('alphabetical: digits as characters', () => {
    expect(names(sortEntries(list, { key: 'alpha', desc: false, foldersFirst: true }))).toEqual(['ordner', 'A.md', 'b10.md', 'b2.md'])
  })
  it('by modification and creation date, descending', () => {
    expect(names(sortEntries(list, { key: 'mtime', desc: true, foldersFirst: false }))).toEqual(['b10.md', 'A.md', 'b2.md', 'ordner'])
    expect(names(sortEntries(list, { key: 'ctime', desc: false, foldersFirst: false }))).toEqual(['ordner', 'b10.md', 'A.md', 'b2.md'])
  })
  it('folders first also when descending', () => {
    expect(names(sortEntries(list, { key: 'natural', desc: true, foldersFirst: true }))).toEqual(['ordner', 'b10.md', 'b2.md', 'A.md'])
  })
})

describe('filter', () => {
  it('markdown only, no hidden, no node_modules', () => {
    const f = makeFilter({ showHidden: false, allFiles: false, glob: '' })
    expect(f('a.md', false)).toBe(true)
    expect(f('a.MARKDOWN', false)).toBe(true)
    expect(f('bild.png', false)).toBe(false)
    expect(f('.geheim.md', false)).toBe(false)
    expect(f('.git', true)).toBe(false)
    expect(f('sub/node_modules', true)).toBe(false)
    expect(f('sub', true)).toBe(true)
  })
  it('hidden and all files', () => {
    const f = makeFilter({ showHidden: true, allFiles: true, glob: '' })
    expect(f('.geheim.md', false)).toBe(true)
    expect(f('bild.png', false)).toBe(true)
    expect(f('.git', true)).toBe(false)
  })
  it('own globs include and exclude', () => {
    const f = makeFilter({ showHidden: false, allFiles: false, glob: '*.png, !entwurf-*  !archiv/**' })
    expect(f('bilder/x.png', false)).toBe(true)
    expect(f('entwurf-1.md', false)).toBe(false)
    expect(f('archiv', true)).toBe(true)
    expect(f('archiv/a.md', false)).toBe(false)
    expect(f('a.md', false)).toBe(true)
  })
  it('glob syntax', () => {
    expect(globToRegExp('**/*.{md,txt}').test('a/b/c.txt')).toBe(true)
    expect(globToRegExp('**/*.{md,txt}').test('c.md')).toBe(true)
    expect(globToRegExp('notiz-?.md').test('notiz-1.md')).toBe(true)
    expect(globToRegExp('notiz-?.md').test('notiz-12.md')).toBe(false)
    expect(globToRegExp('[ab]*.md').test('b.md')).toBe(true)
    expect(globToRegExp('*.md').test('a/b.md')).toBe(false)
  })
})

describe('fuzzy', () => {
  it('letters in order, else no match', () => {
    expect(fuzzyMatch('ntz', 'notiz.md')).not.toBeNull()
    expect(fuzzyMatch('ztn', 'notiz.md')).toBeNull()
    expect(fuzzyMatch('NOT', 'notiz.md')!.positions).toEqual([0, 1, 2])
  })
  it('compact and word-start matches rank first', () => {
    const paths = ['/a/protokoll-neu.md', '/a/notiz-tag.md', '/a/notizen/tag.md', '/b/nachts-ohne-tinte-zu.md']
    const r = rankPaths('notiz', paths, (p) => p).map((x) => x.item)
    expect(r[0]).toBe('/a/notiz-tag.md')
    expect(r).toContain('/a/notizen/tag.md')
    expect(r.at(-1)).toBe('/b/nachts-ohne-tinte-zu.md')
  })
  it('name matches beat folder matches', () => {
    const r = rankPaths('tag', ['/notizen/tag.md', '/tagebuch/x.md'], (p) => p)
    expect(r[0].item).toBe('/notizen/tag.md')
  })
})

describe('outline', () => {
  const src = '# Eins\n\ntext\n\n## Zwei *kursiv*\n\n### Drei ###\n\n## Vier\n\nUnter\n=====\n\n- # in Liste\n'
  const heads = collectHeadings(parse(src).doc)
  it('collects headings with plain text', () => {
    expect(heads.map((h) => [h.level, h.text])).toEqual([[1, 'Eins'], [2, 'Zwei kursiv'], [3, 'Drei'], [2, 'Vier'], [1, 'Unter'], [1, 'in Liste']])
  })
  it('nests by level', () => {
    const t = buildTree(heads)
    expect(t.map((n) => n.text)).toEqual(['Eins', 'Unter', 'in Liste'])
    expect(t[0].children.map((n) => n.text)).toEqual(['Zwei kursiv', 'Vier'])
    expect(t[0].children[0].children[0].text).toBe('Drei')
  })
  it('skipped levels nest under the nearest higher heading', () => {
    const t = buildTree([{ level: 1, text: 'a', pos: 0 }, { level: 3, text: 'b', pos: 1 }, { level: 2, text: 'c', pos: 2 }])
    expect(t[0].children.map((n) => n.text)).toEqual(['b', 'c'])
  })
  it('filter keeps ancestors', () => {
    const t = filterTree(buildTree(heads), 'drei')
    expect(t.map((n) => n.text)).toEqual(['Eins'])
    expect(t[0].children[0].children[0].text).toBe('Drei')
  })
  it('current section by scroll position', () => {
    expect(currentIndex([0, 100, 300], 150)).toBe(1)
    expect(currentIndex([50, 100], 10)).toBe(-1)
  })
})

describe('summary for the file list', () => {
  it('title from first heading, excerpt without markup', () => {
    expect(summarize('---\ntitle: x\n---\n# Mein **Titel**\n\nErster [Absatz](a.md).\n\n- Punkt\n')).toEqual({ title: 'Mein Titel', excerpt: 'Erster Absatz. Punkt' })
  })
  it('first line as title when there is no heading', () => {
    expect(summarize('Hallo\nWelt\n')).toEqual({ title: 'Hallo', excerpt: 'Welt' })
  })
})

describe('file actions with undo', () => {
  let dir: string
  let trashDir: string
  let actions: FileActions
  // freedesktop layout, like shell.trashItem writes it
  const fakeTrash = async (p: string) => {
    mkdirSync(join(trashDir, 'files'), { recursive: true })
    mkdirSync(join(trashDir, 'info'), { recursive: true })
    const name = basename(p)
    renameSync(p, join(trashDir, 'files', name))
    writeFileSync(join(trashDir, 'info', name + '.trashinfo'), `[Trash Info]\nPath=${encodeURI(p)}\nDeletionDate=2026-12-03T12:00:00\n`)
  }
  beforeEach(() => {
    const base = join(homedir(), '.cache/blattwerk-test')
    mkdirSync(base, { recursive: true })
    dir = mkdtempSync(join(base, 'aktionen-'))
    trashDir = join(dir, '.trash')
    writeFileSync(join(dir, 'a b.md'), 'Inhalt')
    mkdirSync(join(dir, 'sub'))
    actions = new FileActions({ trash: fakeTrash, trashDir: () => trashDir })
  })
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  it('rename and undo', async () => {
    const r = await actions.run({ kind: 'rename', path: join(dir, 'a b.md'), name: 'c.md' })
    expect(r).toMatchObject({ ok: true, undoLabel: 'Rename' })
    expect(existsSync(join(dir, 'c.md'))).toBe(true)
    expect((await actions.undo()).ok).toBe(true)
    expect(readFileSync(join(dir, 'a b.md'), 'utf8')).toBe('Inhalt')
    expect((await actions.undo()).ok).toBe(false)
  })
  it('move and undo', async () => {
    await actions.run({ kind: 'move', path: join(dir, 'a b.md'), dir: join(dir, 'sub') })
    expect(existsSync(join(dir, 'sub', 'a b.md'))).toBe(true)
    await actions.undo()
    expect(existsSync(join(dir, 'a b.md'))).toBe(true)
  })
  it('refuses to overwrite and to move a folder into itself', async () => {
    writeFileSync(join(dir, 'sub', 'a b.md'), 'anders')
    expect((await actions.run({ kind: 'move', path: join(dir, 'a b.md'), dir: join(dir, 'sub') })).ok).toBe(false)
    expect((await actions.run({ kind: 'move', path: join(dir, 'sub'), dir: join(dir, 'sub') })).ok).toBe(false)
  })
  it('trash and restore', async () => {
    await actions.run({ kind: 'trash', path: join(dir, 'a b.md') })
    expect(existsSync(join(dir, 'a b.md'))).toBe(false)
    expect((await actions.undo()).ok).toBe(true)
    expect(readFileSync(join(dir, 'a b.md'), 'utf8')).toBe('Inhalt')
    expect(existsSync(join(trashDir, 'info', 'a b.md.trashinfo'))).toBe(false)
  })
  it('new file gets a free name, undo removes it', async () => {
    const r1 = await actions.run({ kind: 'newFile', dir })
    const r2 = await actions.run({ kind: 'newFile', dir })
    expect(basename(r1.path!)).toBe('Untitled.md')
    expect(basename(r2.path!)).toBe('Untitled 2.md')
    await actions.undo()
    expect(existsSync(r2.path!)).toBe(false)
    expect(existsSync(r1.path!)).toBe(true)
  })
})

describe('folder listing', () => {
  let dir: string
  beforeEach(() => {
    const base = join(homedir(), '.cache/blattwerk-test')
    mkdirSync(base, { recursive: true })
    dir = mkdtempSync(join(base, 'liste-'))
    mkdirSync(join(dir, 'sub'))
    mkdirSync(join(dir, '.versteckt'))
    writeFileSync(join(dir, 'eins.md'), '# Eins\n\nText')
    writeFileSync(join(dir, 'sub', 'zwei.md'), 'zwei')
    writeFileSync(join(dir, 'bild.png'), '')
    utimesSync(join(dir, 'eins.md'), 1000, 1000)
  })
  afterEach(() => rmSync(dir, { recursive: true, force: true }))
  it('walks subfolders and applies the filter', async () => {
    const l = await listFolder(dir, { showHidden: false, allFiles: false, glob: '' })
    expect(l.entries.map((x) => x.rel).sort()).toEqual(['eins.md', 'sub', 'sub/zwei.md'])
    const eins = l.entries.find((x) => x.name === 'eins.md')!
    expect(eins).toMatchObject({ title: 'Eins', excerpt: 'Text', mtime: 1000 * 1000 })
  })
})

describe('recent items', () => {
  it('front insert, no duplicates, pinned survive limit and clearing', () => {
    let l: RecentItem[] = addRecent([], '/a', 1).map((r) => ({ ...r, pinned: true }))
    for (let i = 0; i < RECENT_MAX + 5; i++) l = addRecent(l, '/f' + i, 10 + i)
    l = addRecent(l, '/f20', 100)
    expect(l.filter((r) => r.path === '/f20').length).toBe(1)
    expect(l[0].path).toBe('/f20')
    expect(l.find((r) => r.path === '/a')?.pinned).toBe(true)
    expect(l.filter((r) => !r.pinned).length).toBe(RECENT_MAX)
    expect(orderRecent(l)[0].path).toBe('/a')
    expect(clearRecent(l).map((r) => r.path)).toEqual(['/a'])
  })
})

describe('search with ripgrep', () => {
  let dir: string
  beforeEach(() => {
    const base = join(homedir(), '.cache/blattwerk-test')
    mkdirSync(base, { recursive: true })
    dir = mkdtempSync(join(base, 'suche-'))
    mkdirSync(join(dir, 'sub'))
    writeFileSync(join(dir, 'a.md'), 'Rose und Rosen\nrose klein\nÄpfel Rose\n')
    writeFileSync(join(dir, 'sub', 'b.md'), 'Rosengarten\n')
    writeFileSync(join(dir, 'c.bak'), 'Rose\n')
  })
  afterEach(() => rmSync(dir, { recursive: true, force: true }))
  const f = { showHidden: false, allFiles: false, glob: '' }
  const o = { caseSensitive: false, wholeWord: false, regex: false }
  it('case-insensitive by default, markdown only, grouped by file', async () => {
    const r = await searchFolder(dir, { ...o, query: 'rose' }, f)
    expect(r.files.map((x) => x.rel)).toEqual(['a.md', 'sub/b.md'])
    expect(r.files.map((x) => x.path)).toEqual([join(dir, 'a.md'), join(dir, 'sub', 'b.md')])
    expect(r.total).toBe(5)
    const hit = r.files[0].hits[2]
    expect(hit.line).toBe(3)
    expect(hit.text.slice(...hit.ranges[0])).toBe('Rose')
  })
  it('case, whole word, regex', async () => {
    expect((await searchFolder(dir, { ...o, query: 'rose', caseSensitive: true }, f)).total).toBe(1)
    expect((await searchFolder(dir, { ...o, query: 'Rose', wholeWord: true, caseSensitive: true }, f)).total).toBe(2)
    expect((await searchFolder(dir, { ...o, query: 'Rosen?\\b', regex: true }, f)).total).toBe(4)
    expect((await searchFolder(dir, { ...o, query: '(', regex: true }, f)).error).toBeTruthy()
  })
  it('uses the ripgrep of this system from node_modules unless BLATTWERK_RG is set', () => {
    const own = bundledRg(join(process.cwd(), 'node_modules'))
    expect(own).toBeTruthy()
    expect(existsSync(own!)).toBe(true)
    const saved = process.env.BLATTWERK_RG
    try {
      delete process.env.BLATTWERK_RG
      expect(rgPath()).toBe(own)
      process.env.BLATTWERK_RG = join(dir, 'rg')
      expect(rgPath()).toBe(join(dir, 'rg'))
    } finally {
      if (saved === undefined) delete process.env.BLATTWERK_RG
      else process.env.BLATTWERK_RG = saved
    }
  })
  it('paths of hits on Windows and elsewhere', () => {
    expect(hitFile('/home/u/notes', './sub/b.md', posix)).toEqual({ rel: 'sub/b.md', path: '/home/u/notes/sub/b.md' })
    // a backslash is part of a file name outside Windows
    expect(hitFile('/n', './a\\b.md', posix)).toEqual({ rel: 'a\\b.md', path: '/n/a\\b.md' })
    for (const hit of ['.\\sub\\b.md', './sub/b.md', '.\\sub/b.md']) {
      expect(hitFile('C:\\Users\\u\\notes', hit, win32)).toEqual({ rel: 'sub/b.md', path: 'C:\\Users\\u\\notes\\sub\\b.md' })
    }
    expect(hitFile('\\\\server\\share', '.\\a.md', win32)).toEqual({ rel: 'a.md', path: '\\\\server\\share\\a.md' })
  })
  it('takes the executable from next to the asar archive in the packaged app', () => {
    const bin = join(dir, 'app.asar.unpacked', 'node_modules', '@vscode', 'ripgrep-win32-arm64', 'bin')
    mkdirSync(bin, { recursive: true })
    writeFileSync(join(bin, 'rg.exe'), '')
    const nodeModules = join(dir, 'app.asar', 'node_modules')
    expect(bundledRg(nodeModules, 'win32', 'arm64')).toBe(join(bin, 'rg.exe'))
    expect(bundledRg(nodeModules, 'darwin', 'x64')).toBeNull()
  })
})
