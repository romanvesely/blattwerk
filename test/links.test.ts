import { describe, it, expect } from 'vitest'
import { EditorState } from 'prosemirror-state'
import { parse } from '../src/editor/parse'
import { documentAnchors, findAnchor, linkAt } from '../src/editor/links'
import { resolveLink, type Fs } from '../src/main/files/links'

const doc = (src: string) => parse(src).doc
const textAt = (d: ReturnType<typeof doc>, pos: number) => d.nodeAt(pos)!.textContent

describe('anchors in the document', () => {
  const d = doc(
    '# Ziel hier\n\nText\n\n## Ziel *hier*!\n\nZiel hier\n---\n\n> ### `Code` & Über\n\n<a name="marke"></a>\n\nmit <a id=\'inline\'>Anker</a>\n',
  )
  it('slugs from the visible text, repeats with -1, -2', () => {
    expect(documentAnchors(d).map((a) => a.id)).toEqual(['ziel-hier', 'ziel-hier-1', 'ziel-hier-2', 'code-über', 'marke', 'inline'])
  })
  it('finds headings and HTML anchors', () => {
    expect(textAt(d, findAnchor(d, 'ziel-hier')!)).toBe('# Ziel hier')
    expect(textAt(d, findAnchor(d, 'ziel-hier-1')!)).toBe('## Ziel *hier*!')
    expect(textAt(d, findAnchor(d, 'ziel-hier-2')!)).toBe('Ziel hier')
    expect(textAt(d, findAnchor(d, 'code-%C3%BCber')!)).toBe('### `Code` & Über')
    expect(textAt(d, findAnchor(d, 'marke')!)).toContain('name="marke"')
    expect(textAt(d, findAnchor(d, 'inline')!)).toContain('Anker')
  })
  it('an anchor written as heading text, case does not matter', () => {
    expect(textAt(d, findAnchor(d, 'Ziel hier')!)).toBe('# Ziel hier')
    expect(textAt(d, findAnchor(d, 'ZIEL-HIER-1')!)).toBe('## Ziel *hier*!')
    expect(findAnchor(d, 'fehlt')).toBeNull()
  })
})

describe('link at a position', () => {
  const at = (src: string, needle: string, delta = 0) => {
    const d = doc(src)
    let pos = -1
    d.descendants((n, p) => {
      if (pos < 0 && n.isTextblock && n.textContent.includes(needle)) pos = p + 1 + n.textContent.indexOf(needle) + delta
      return pos < 0
    })
    return linkAt(EditorState.create({ doc: d }), pos, parse(src).session.refs)?.href ?? null
  }
  it('inline, reference and autolinks', () => {
    expect(at('Vor [hin](#ziel-hier) nach', 'hin', 1)).toBe('#ziel-hier')
    expect(at('Vor [hin](#ziel-hier) nach', 'ziel', 0)).toBe('#ziel-hier')
    expect(at('Vor [hin](#ziel-hier) nach', 'Vor', 1)).toBeNull()
    expect(at('[ref][r]\n\n[r]: andere.md#abschnitt', 'ref', 0)).toBe('andere.md#abschnitt')
    expect(at('siehe <https://example.org/a>', 'example', 0)).toBe('https://example.org/a')
    expect(at('# Kopf [x](datei)', 'x', 0)).toBe('datei')
    expect(at('[a](eins)[b](zwei)', 'b', 0)).toBe('zwei')
  })
  it('none in code', () => {
    expect(at('`[a](b)`', 'a', 0)).toBeNull()
    expect(at('```\n[a](b)\n```\n', 'a', 0)).toBeNull()
  })
})

describe('link targets', () => {
  const fs = (files: string[], dirs: string[] = []): Fs => ({
    exists: (p) => files.includes(p) || dirs.includes(p),
    isDir: (p) => dirs.includes(p),
  })
  const files = fs(['/home/a/andere.md', '/home/a/notiz.markdown', '/home/a/bild.png', '/srv/doku/start.md', '/home/static/seite.md'], ['/home/a/ordner'])
  const doc = '/home/a/text.md'

  it('anchors and addresses', () => {
    expect(resolveLink('#ziel%20hier', doc, null, files, 'linux')).toEqual({ kind: 'anchor', anchor: 'ziel hier' })
    expect(resolveLink('https://example.org', doc, null, files, 'linux')).toEqual({ kind: 'external', url: 'https://example.org' })
    expect(resolveLink('mailto:x@y.de', doc, null, files, 'linux')).toEqual({ kind: 'external', url: 'mailto:x@y.de' })
  })
  it('relative, absolute, file:, with anchor', () => {
    expect(resolveLink('andere.md#abschnitt', doc, null, files, 'linux')).toMatchObject({ kind: 'file', path: '/home/a/andere.md', anchor: 'abschnitt', exists: true, markdown: true })
    expect(resolveLink('./andere.md', doc, null, files, 'linux')).toMatchObject({ path: '/home/a/andere.md', anchor: '' })
    expect(resolveLink('/srv/doku/start.md', doc, null, files, 'linux')).toMatchObject({ path: '/srv/doku/start.md', exists: true })
    expect(resolveLink('file:///srv/doku/start.md#x', doc, null, files, 'linux')).toMatchObject({ path: '/srv/doku/start.md', anchor: 'x' })
    expect(resolveLink('bild.png', doc, null, files, 'linux')).toMatchObject({ path: '/home/a/bild.png', exists: true, markdown: false })
    expect(resolveLink('ordner', doc, null, files, 'linux')).toMatchObject({ path: '/home/a/ordner', isDir: true, markdown: false })
  })
  it('extension optional', () => {
    expect(resolveLink('andere#abschnitt', doc, null, files, 'linux')).toMatchObject({ path: '/home/a/andere.md', exists: true, anchor: 'abschnitt' })
    expect(resolveLink('notiz', doc, null, files, 'linux')).toMatchObject({ path: '/home/a/notiz.markdown', exists: true })
  })
  it('typora-root-url as base', () => {
    expect(resolveLink('seite.md', doc, '../static', files, 'linux')).toMatchObject({ path: '/home/static/seite.md', exists: true })
    expect(resolveLink('/seite', doc, '/home/static', files, 'linux')).toMatchObject({ path: '/home/static/seite.md', exists: true })
    // an existing absolute path wins over the root
    expect(resolveLink('/srv/doku/start.md', doc, '/home/static', files, 'linux')).toMatchObject({ path: '/srv/doku/start.md' })
    // web root: files still relative to the document
    expect(resolveLink('andere.md', doc, 'https://example.org', files, 'linux')).toMatchObject({ path: '/home/a/andere.md' })
  })
  it('missing targets: what can be created', () => {
    expect(resolveLink('neu.md#a', doc, null, files, 'linux')).toMatchObject({ path: '/home/a/neu.md', exists: false, create: 'file', anchor: 'a' })
    expect(resolveLink('unter/neu', doc, null, files, 'linux')).toMatchObject({ path: '/home/a/unter/neu.md', folder: '/home/a/unter/neu', create: 'either' })
    expect(resolveLink('neuer%20ordner/', doc, null, files, 'linux')).toMatchObject({ path: '/home/a/neuer ordner', create: 'folder', isDir: true })
    expect(resolveLink('fehlt.png', doc, null, files, 'linux')).toMatchObject({ exists: false, create: null })
    expect(resolveLink('/seite-neu', doc, '/home/static', files, 'linux')).toMatchObject({ path: '/home/static/seite-neu.md', create: 'either' })
  })
  it('relative paths need a saved document', () => {
    expect(resolveLink('andere.md', null, null, files, 'linux').kind).toBe('error')
    expect(resolveLink('/srv/doku/start.md', null, null, files, 'linux')).toMatchObject({ exists: true })
  })
})

describe('link targets on Windows', () => {
  const winFs = (files: string[], dirs: string[] = []): Fs => ({
    exists: (p) => files.includes(p) || dirs.includes(p),
    isDir: (p) => dirs.includes(p),
  })
  const files = winFs(['C:\\Users\\a\\andere.md', 'C:\\Users\\a\\unter\\b.md', 'D:\\doku\\start.md', 'C:\\static\\seite.md', 'C:\\oben.md', '\\\\srv\\share\\x.md'], ['C:\\Users\\a\\ordner'])
  const doc = 'C:\\Users\\a\\text.md'
  const link = (href: string, root: string | null = null) => resolveLink(href, doc, root, files, 'win32')

  it('a drive letter is a path, not an address', () => {
    expect(link('D:\\doku\\start.md#x')).toMatchObject({ kind: 'file', path: 'D:\\doku\\start.md', anchor: 'x', exists: true, markdown: true })
    expect(link('D:/doku/start.md')).toMatchObject({ kind: 'file', path: 'D:\\doku\\start.md', exists: true })
    expect(link('https://example.org')).toEqual({ kind: 'external', url: 'https://example.org' })
    // the same text on Linux stays an address
    expect(resolveLink('D:/doku/start.md', '/home/a/t.md', null, files, 'linux')).toMatchObject({ kind: 'external' })
  })
  it('relative paths with backslashes or slashes, UNC and file: URLs', () => {
    expect(link('unter\\b.md')).toMatchObject({ path: 'C:\\Users\\a\\unter\\b.md', exists: true })
    expect(link('./unter/b')).toMatchObject({ path: 'C:\\Users\\a\\unter\\b.md', exists: true })
    expect(link('ordner')).toMatchObject({ path: 'C:\\Users\\a\\ordner', isDir: true })
    expect(link('\\\\srv\\share\\x.md')).toMatchObject({ path: '\\\\srv\\share\\x.md', exists: true })
    expect(link('file:///D:/doku/start.md')).toMatchObject({ path: 'D:\\doku\\start.md', exists: true })
  })
  it('/ starts at the top of the document drive', () => {
    expect(link('/oben.md')).toMatchObject({ path: 'C:\\oben.md', exists: true })
  })
  it('typora-root-url as a Windows folder', () => {
    expect(link('seite.md', 'C:\\static')).toMatchObject({ path: 'C:\\static\\seite.md', exists: true })
    expect(link('/seite', 'C:/static')).toMatchObject({ path: 'C:\\static\\seite.md', exists: true })
    expect(link('seite.md', '..\\..\\static')).toMatchObject({ path: 'C:\\static\\seite.md', exists: true })
    expect(link('seite.md', 'file:///C:/static')).toMatchObject({ path: 'C:\\static\\seite.md', exists: true })
  })
  it('missing targets: folder with a trailing backslash, file to create', () => {
    expect(link('neu\\')).toMatchObject({ path: 'C:\\Users\\a\\neu', create: 'folder' })
    expect(link('neu')).toMatchObject({ path: 'C:\\Users\\a\\neu.md', folder: 'C:\\Users\\a\\neu', create: 'either' })
  })
})
