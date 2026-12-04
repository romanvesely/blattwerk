import { describe, it, expect } from 'vitest'
import { makeImageResolver, yamlRootUrl } from '../src/renderer/image-path'

describe('image paths', () => {
  it('relative to the document folder', () => {
    const r = makeImageResolver('/home/a/notiz.md', '')
    expect(r('bilder/rosa.png')).toBe('file:///home/a/bilder/rosa.png')
    expect(r('./bilder/lila.png')).toBe('file:///home/a/bilder/lila.png')
    expect(r('../x.png')).toBe('file:///home/x.png')
  })
  it('folders with spaces and encoded destinations', () => {
    const r = makeImageResolver('/home/my folder/n.md', '')
    expect(r('my%20image.png')).toBe('file:///home/my%20folder/my%20image.png')
  })
  it('absolute paths and URLs stay', () => {
    const r = makeImageResolver('/home/a/n.md', '')
    expect(r('/srv/b.png')).toBe('file:///srv/b.png')
    expect(r('https://example.org/b.png')).toBe('https://example.org/b.png')
    expect(r('data:image/png;base64,AA')).toBe('data:image/png;base64,AA')
  })
  it('typora-root-url from YAML', () => {
    expect(yamlRootUrl('---\ntitle: x\ntypora-root-url: ../static\n---\n# h\n')).toBe('../static')
    expect(yamlRootUrl('---\ntypora-root-url: "/srv/www"\n---\n')).toBe('/srv/www')
    expect(yamlRootUrl('text\n---\ntypora-root-url: x\n---\n')).toBeNull()
    const rel = makeImageResolver('/home/a/n.md', '---\ntypora-root-url: ../static\n---\n')
    expect(rel('/img/b.png')).toBe('file:///home/static/img/b.png')
    expect(rel('img/b.png')).toBe('file:///home/static/img/b.png')
    const web = makeImageResolver('/home/a/n.md', '---\ntypora-root-url: https://example.org/blog\n---\n')
    expect(web('/img/b.png')).toBe('https://example.org/blog/img/b.png')
  })
  it('untitled document: relative paths cannot resolve', () => {
    expect(makeImageResolver(null, '')('b.png')).toBe('b.png')
  })
  it('Windows: drive letters, backslashes, UNC paths', () => {
    const r = makeImageResolver('C:\\Users\\a\\my notes\\n.md', '', 'win32')
    expect(r('bilder/rosa.png')).toBe('file:///C:/Users/a/my%20notes/bilder/rosa.png')
    expect(r('bilder\\rosa.png')).toBe('file:///C:/Users/a/my%20notes/bilder/rosa.png')
    expect(r('..\\x.png')).toBe('file:///C:/Users/a/x.png')
    expect(r('D:/bilder/x.png')).toBe('file:///D:/bilder/x.png')
    expect(r('D:\\bilder\\x.png')).toBe('file:///D:/bilder/x.png')
    expect(r('\\\\srv\\share\\x.png')).toBe('file://srv/share/x.png')
    // `/` starts at the top of the document's drive
    expect(r('/img/x.png')).toBe('file:///C:/img/x.png')
    expect(r('https://example.org/b.png')).toBe('https://example.org/b.png')
    expect(makeImageResolver('\\\\srv\\share\\n.md', '', 'win32')('a.png')).toBe('file://srv/share/a.png')
  })
  it('Windows: typora-root-url', () => {
    const abs = makeImageResolver('C:\\notes\\n.md', '---\ntypora-root-url: D:\\www\n---\n', 'win32')
    expect(abs('/img/b.png')).toBe('file:///D:/www/img/b.png')
    const rel = makeImageResolver('C:\\notes\\n.md', '---\ntypora-root-url: ..\\static\n---\n', 'win32')
    expect(rel('img/b.png')).toBe('file:///C:/static/img/b.png')
    const top = makeImageResolver('D:\\notes\\n.md', '---\ntypora-root-url: /www\n---\n', 'win32')
    expect(top('/img/b.png')).toBe('file:///D:/www/img/b.png')
  })
  it('a drive letter means nothing on Linux', () => {
    expect(makeImageResolver('/home/a/n.md', '', 'linux')('D:/x.png')).toBe('D:/x.png')
  })
})
