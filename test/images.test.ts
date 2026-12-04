import { describe, it, expect } from 'vitest'
import { dataFileName, folderPath, freeName, insertTarget, urlFileName, type TargetInput } from '../src/main/images/rules'
import { destPath, escapeDest, markdownDest, resolveDest, rootDirOf, writeDest } from '../src/main/images/paths'
import { parseUploadOutput, uploaderCommand, fullCommand, shellCall, shq } from '../src/main/images/upload'
import { DEFAULT_PREFS, type Prefs } from '../src/prefs/schema'
import { htmlImage, mdImage, setZoom, styleZoom, toggleSyntax, withDest, yamlValue, newImage } from '../src/editor/nodes/image-syntax'

const img = (part: Partial<Prefs['image']>): Prefs['image'] => ({ ...DEFAULT_PREFS.image, ...part })
const target = (part: Partial<Prefs['image']>, more: Partial<TargetInput> = {}) =>
  insertTarget({ image: img(part), yamlCopyTo: null, docPath: '/home/a/note.md', source: 'local', dataDir: '/cfg/images', home: '/home/a', platform: 'linux', ...more })

describe('Target folder rules', () => {
  it('rules of the setting', () => {
    expect(target({ onInsert: 'folder', applyToLocal: true })).toEqual({ kind: 'copy', dir: '/home/a', auto: true })
    expect(target({ onInsert: 'assets', applyToLocal: true })).toEqual({ kind: 'copy', dir: '/home/a/assets', auto: true })
    expect(target({ onInsert: 'file-assets', applyToLocal: true })).toEqual({ kind: 'copy', dir: '/home/a/note.assets', auto: true })
    expect(target({ onInsert: 'custom', customFolder: '../images/${filename}', applyToLocal: true })).toEqual({ kind: 'copy', dir: '/home/images/note', auto: false })
    expect(target({ onInsert: 'custom', customFolder: '~/Pictures', applyToLocal: true })).toEqual({ kind: 'copy', dir: '/home/a/Pictures', auto: false })
    expect(target({ onInsert: 'upload', applyToLocal: true })).toEqual({ kind: 'upload' })
    expect(target({ onInsert: 'none', applyToLocal: true })).toEqual({ kind: 'keep' })
  })
  it('local and online kept apart', () => {
    expect(target({ onInsert: 'assets', applyToLocal: false })).toEqual({ kind: 'keep' })
    expect(target({ onInsert: 'assets', applyToOnline: true }, { source: 'online' })).toMatchObject({ kind: 'copy', dir: '/home/a/assets' })
    expect(target({ onInsert: 'assets', applyToLocal: true, applyToOnline: false }, { source: 'online' })).toEqual({ kind: 'keep' })
  })
  it('data from the clipboard always needs a place', () => {
    expect(target({ onInsert: 'none' }, { source: 'data' })).toEqual({ kind: 'copy', dir: '/cfg/images', auto: true })
    expect(target({ onInsert: 'assets' }, { source: 'data' })).toEqual({ kind: 'copy', dir: '/home/a/assets', auto: true })
  })
  it('unsaved document', () => {
    expect(target({ onInsert: 'assets', applyToLocal: true }, { docPath: null })).toEqual({ kind: 'needSave', folder: './assets' })
    expect(target({ onInsert: 'custom', customFolder: '/srv/bilder', applyToLocal: true }, { docPath: null })).toMatchObject({ kind: 'copy', dir: '/srv/bilder' })
  })
  it('YAML takes precedence', () => {
    expect(target({ onInsert: 'assets', applyToLocal: true }, { yamlCopyTo: './img' })).toEqual({ kind: 'copy', dir: '/home/a/img', auto: false })
    // a YAML folder takes local images even with the switch off
    expect(target({ onInsert: 'none' }, { yamlCopyTo: '${filename}.bilder' })).toEqual({ kind: 'copy', dir: '/home/a/note.bilder', auto: false })
    // upload only with the permission
    expect(target({ onInsert: 'assets', applyToLocal: true, uploadFromYaml: true }, { yamlCopyTo: 'upload' })).toEqual({ kind: 'upload' })
    expect(target({ onInsert: 'assets', applyToLocal: true }, { yamlCopyTo: 'upload' })).toMatchObject({ kind: 'keep', notice: expect.stringContaining('Allow it first') })
  })
  it('folder paths and names', () => {
    expect(folderPath('./', '/a/b.md', '', 'linux')).toBe('/a')
    expect(folderPath('./x/', '/a/b.md', '', 'linux')).toBe('/a/x')
    expect(folderPath('./x', null, '', 'linux')).toBeNull()
    expect(freeName('a.png', (n) => ['a.png', 'a-2.png'].includes(n))).toBe('a-3.png')
    expect(dataFileName('image/jpeg', new Date(2026, 11, 3, 9, 5, 7))).toBe('image-20261203-090507.jpg')
    expect(urlFileName('https://example.org/x/Rosa%20Bild.png?s=1', null)).toBe('Rosa Bild.png')
    expect(urlFileName('https://example.org/bild', 'image/webp')).toBe('bild.webp')
  })
})

describe('Building paths and escaping', () => {
  const o = { docDir: '/home/a', rootDir: null, relative: true, dotSlash: false, escape: true, platform: 'linux' as const }
  it('relative preferred, ./ enforced', () => {
    expect(destPath('/home/a/assets/x.png', o)).toBe('assets/x.png')
    expect(destPath('/home/a/assets/x.png', { ...o, dotSlash: true })).toBe('./assets/x.png')
    expect(destPath('/home/b/x.png', { ...o, dotSlash: true })).toBe('../b/x.png')
    expect(destPath('/home/a/x.png', { ...o, relative: false })).toBe('/home/a/x.png')
    expect(destPath('/home/a/x.png', { ...o, docDir: null })).toBe('/home/a/x.png')
  })
  it('typora-root-url', () => {
    expect(destPath('/srv/www/img/x.png', { ...o, rootDir: '/srv/www' })).toBe('/img/x.png')
    expect(rootDirOf('../static', '/home/a', 'linux')).toBe('/home/static')
    expect(rootDirOf('https://example.org', '/home/a', 'linux')).toBeNull()
  })
  it('escaping', () => {
    expect(escapeDest('img/example file.png')).toBe('img/example%20file.png')
    expect(escapeDest('a(1)#b.png')).toBe('a%281%29%23b.png')
    expect(escapeDest('bilder/größe.png')).toBe('bilder/größe.png')
    expect(writeDest('mein bild.png', false)).toBe('<mein bild.png>')
    expect(writeDest('a(b.png', false)).toBe('<a(b.png>')
    expect(writeDest('a(b).png', false)).toBe('a(b).png')
    expect(markdownDest('/home/a/x y.png', o)).toBe('x%20y.png')
    expect(markdownDest('https://example.org/a b.png', o)).toBe('https://example.org/a%20b.png')
  })
  it('back to the file', () => {
    expect(resolveDest('x%20y.png', '/home/a', null, 'linux')).toEqual({ kind: 'file', path: '/home/a/x y.png' })
    expect(resolveDest('<mein bild.png>', '/home/a', null, 'linux')).toEqual({ kind: 'file', path: '/home/a/mein bild.png' })
    expect(resolveDest('/img/x.png', '/home/a', '/srv/www', 'linux')).toEqual({ kind: 'file', path: '/srv/www/img/x.png' })
    expect(resolveDest('https://e.org/x.png', '/home/a', null, 'linux')).toEqual({ kind: 'url', url: 'https://e.org/x.png' })
    expect(resolveDest('file:///tmp/a%20b.png', null, null, 'linux')).toEqual({ kind: 'file', path: '/tmp/a b.png' })
    expect(resolveDest('x.png', null, null, 'linux')).toEqual({ kind: 'other' })
  })
})

describe('Upload output', () => {
  it('the last N lines are the addresses', () => {
    const out = '[PicGo INFO]: Before transform\n[PicGo SUCCESS]:\nhttps://img.example/a.png\nhttps://img.example/b.png\n\n'
    expect(parseUploadOutput(out, 2)).toEqual(['https://img.example/a.png', 'https://img.example/b.png'])
    expect(parseUploadOutput(out, 1)).toEqual(['https://img.example/b.png'])
    expect(parseUploadOutput(out, 3)).toBeNull()
    expect(parseUploadOutput('fehler\n', 1)).toBeNull()
    expect(parseUploadOutput('\x1b[32mhttps://x.org/a.png\x1b[0m\n', 1)).toEqual(['https://x.org/a.png'])
  })
  it('commands and templates', () => {
    expect(uploaderCommand(img({ uploader: 'none' }), null, 'linux')).toBeNull()
    expect(uploaderCommand(img({ uploader: 'picgo' }), null, 'linux')).toBe(`'picgo' upload`)
    expect(uploaderCommand(img({ uploader: 'piclist', uploaderPath: '/opt/PicList' }), null, 'linux')).toBe(`'/opt/PicList' upload`)
    expect(uploaderCommand(img({ uploader: 'upgit' }), null, 'linux')).toBe(`'upgit'`)
    expect(uploaderCommand(img({ uploader: 'command', uploaderCommand: 'hoch --doc ${filepath} --name ${filename}' }), "/a/it's.md", 'linux')).toBe(
      `hoch --doc '/a/it'\\''s.md' --name 'it'\\''s.md'`,
    )
    expect(fullCommand('hoch', ['/a/b c.png'], 'linux')).toBe(`hoch '/a/b c.png'`)
  })
})

describe('Windows image paths', () => {
  const o = { docDir: 'C:\\Users\\a\\notes', rootDir: null, relative: true, dotSlash: false, escape: true, platform: 'win32' as const }
  it('target folders from the rules', () => {
    const win = (part: Partial<Prefs['image']>) =>
      insertTarget({ image: img({ applyToLocal: true, ...part }), yamlCopyTo: null, docPath: 'C:\\Users\\a\\notes\\note.md', source: 'local', dataDir: 'C:\\cfg\\images', home: 'C:\\Users\\a', platform: 'win32' })
    expect(win({ onInsert: 'assets' })).toEqual({ kind: 'copy', dir: 'C:\\Users\\a\\notes\\assets', auto: true })
    expect(win({ onInsert: 'file-assets' })).toEqual({ kind: 'copy', dir: 'C:\\Users\\a\\notes\\note.assets', auto: true })
    expect(win({ onInsert: 'custom', customFolder: 'D:\\Bilder\\' })).toMatchObject({ kind: 'copy', dir: 'D:\\Bilder' })
    expect(win({ onInsert: 'custom', customFolder: '..\\bilder' })).toMatchObject({ kind: 'copy', dir: 'C:\\Users\\a\\bilder' })
    expect(win({ onInsert: 'custom', customFolder: '~\\Pictures' })).toMatchObject({ kind: 'copy', dir: 'C:\\Users\\a\\Pictures' })
    expect(folderPath('\\bilder', 'C:\\Users\\a\\n.md', '', 'win32')).toBe('C:\\bilder')
    expect(folderPath('D:\\', 'C:\\Users\\a\\n.md', '', 'win32')).toBe('D:\\')
  })
  it('Markdown gets forward slashes, other drives stay absolute', () => {
    expect(destPath('C:\\Users\\a\\notes\\assets\\x.png', o)).toBe('assets/x.png')
    expect(destPath('C:\\Users\\a\\notes\\assets\\x.png', { ...o, dotSlash: true })).toBe('./assets/x.png')
    expect(destPath('C:\\Users\\a\\bilder\\x.png', o)).toBe('../bilder/x.png')
    expect(destPath('D:\\bilder\\x.png', o)).toBe('D:/bilder/x.png')
    expect(destPath('C:\\Users\\a\\notes\\x.png', { ...o, relative: false })).toBe('C:/Users/a/notes/x.png')
    expect(destPath('C:\\www\\img\\x.png', { ...o, rootDir: 'C:\\www' })).toBe('/img/x.png')
    expect(markdownDest('D:\\meine bilder\\x.png', o)).toBe('D:/meine%20bilder/x.png')
    expect(markdownDest('C:\\Users\\a\\notes\\x y.png', { ...o, escape: false })).toBe('<x y.png>')
  })
  it('destinations back to files', () => {
    const d = 'C:\\Users\\a\\notes'
    expect(resolveDest('assets/x%20y.png', d, null, 'win32')).toEqual({ kind: 'file', path: 'C:\\Users\\a\\notes\\assets\\x y.png' })
    expect(resolveDest('assets\\x.png', d, null, 'win32')).toEqual({ kind: 'file', path: 'C:\\Users\\a\\notes\\assets\\x.png' })
    expect(resolveDest('D:/bilder/x.png', d, null, 'win32')).toEqual({ kind: 'file', path: 'D:\\bilder\\x.png' })
    expect(resolveDest('D:\\bilder\\x.png', d, null, 'win32')).toEqual({ kind: 'file', path: 'D:\\bilder\\x.png' })
    expect(resolveDest('\\\\srv\\share\\x.png', d, null, 'win32')).toEqual({ kind: 'file', path: '\\\\srv\\share\\x.png' })
    expect(resolveDest('file:///D:/bilder/x%20y.png', d, null, 'win32')).toEqual({ kind: 'file', path: 'D:\\bilder\\x y.png' })
    expect(resolveDest('/img/x.png', d, null, 'win32')).toEqual({ kind: 'file', path: 'C:\\img\\x.png' })
    expect(resolveDest('/img/x.png', d, 'C:\\www', 'win32')).toEqual({ kind: 'file', path: 'C:\\www\\img\\x.png' })
    expect(resolveDest('//cdn.example.org/x.png', d, null, 'win32')).toEqual({ kind: 'url', url: 'https://cdn.example.org/x.png' })
    // on Linux a drive letter is no file
    expect(resolveDest('D:/bilder/x.png', '/home/a', null, 'linux')).toEqual({ kind: 'other' })
  })
  it('typora-root-url as a Windows folder', () => {
    expect(rootDirOf('C:\\www\\', 'C:\\Users\\a', 'win32')).toBe('C:\\www')
    expect(rootDirOf('C:/www', 'C:\\Users\\a', 'win32')).toBe('C:\\www')
    expect(rootDirOf('..\\static', 'C:\\Users\\a', 'win32')).toBe('C:\\Users\\static')
    expect(rootDirOf('/www', 'D:\\notes', 'win32')).toBe('D:\\www')
    expect(rootDirOf('file:///D:/www', null, 'win32')).toBe('D:\\www')
    expect(rootDirOf('https://example.org', 'C:\\Users\\a', 'win32')).toBeNull()
  })
})

describe('Upload command per system', () => {
  it('Linux and macOS: single quotes and /bin/sh', () => {
    for (const p of ['linux', 'darwin'] as const) {
      expect(shq("it's", p)).toBe(`'it'\\''s'`)
      expect(fullCommand(uploaderCommand(img({ uploader: 'picgo' }), null, p)!, ['/a/b c.png'], p)).toBe(`'picgo' upload '/a/b c.png'`)
      expect(shellCall('x', p)).toEqual({ file: '/bin/sh', args: ['-c', 'x'], verbatim: false })
    }
  })
  it('Windows: double quotes and cmd.exe', () => {
    expect(shq('C:\\Bilder\\a b.png', 'win32')).toBe('"C:\\Bilder\\a b.png"')
    expect(uploaderCommand(img({ uploader: 'picgo' }), null, 'win32')).toBe('"picgo" upload')
    expect(uploaderCommand(img({ uploader: 'upgit', uploaderPath: 'C:\\Tools\\upgit.exe' }), null, 'win32')).toBe('"C:\\Tools\\upgit.exe"')
    expect(uploaderCommand(img({ uploader: 'command', uploaderCommand: 'hoch ${filepath} ${filename}' }), 'C:\\notes\\n.md', 'win32')).toBe('hoch "C:\\notes\\n.md" "n.md"')
    expect(fullCommand('"picgo" upload', ['C:\\a b.png', 'D:\\c.png'], 'win32')).toBe('"picgo" upload "C:\\a b.png" "D:\\c.png"')
    expect(shellCall('"picgo" upload "C:\\a.png"', 'win32', 'C:\\Windows\\system32\\cmd.exe')).toEqual({
      file: 'C:\\Windows\\system32\\cmd.exe',
      args: ['/d', '/s', '/c', '""picgo" upload "C:\\a.png""'],
      verbatim: true,
    })
    expect(shellCall('x', 'win32', '').file).toBe('cmd.exe')
  })
})

describe('Image syntax', () => {
  it('reads the parts', () => {
    expect(mdImage('![Rosa](bilder/rosa.png "T")')).toMatchObject({ alt: 'Rosa', dest: 'bilder/rosa.png', title: 'T' })
    expect(mdImage('![a](<mein bild.png>)')).toMatchObject({ dest: '<mein bild.png>' })
    expect(mdImage('![a](x(1).png)')).toMatchObject({ dest: 'x(1).png' })
    expect(mdImage('![a][ref]')).toBeNull()
    expect(htmlImage('<img src="a.png" width="40" alt="HTML-Bild">')).toMatchObject({ dest: 'a.png', alt: 'HTML-Bild', attrs: [['width', '40']] })
    expect(styleZoom('zoom:50%;')).toBe(0.5)
    expect(styleZoom('width: 3px; zoom: 1.5')).toBe(1.5)
  })
  it('switch, zoom, new address', () => {
    expect(toggleSyntax('![Rosa](bilder/rosa.png)')).toBe('<img src="bilder/rosa.png" alt="Rosa" />')
    expect(toggleSyntax('<img src="mein bild.png" alt="x" />')).toBe('![x](<mein bild.png>)')
    expect(setZoom('![Rosa](a.png)', 50)).toBe('<img src="a.png" alt="Rosa" style="zoom:50%;" />')
    expect(setZoom('<img src="a.png" alt="Rosa" style="zoom:50%;" />', null)).toBe('![Rosa](a.png)')
    expect(setZoom('<img src="a.png" alt="R" width="40">', 80)).toBe('<img src="a.png" alt="R" style="zoom:80%;" />')
    expect(withDest('![a](alt.png "t")', 'neu/b.png')).toBe('![a](neu/b.png "t")')
    expect(withDest('<img width=40 src=alt.png>', '<neu b.png>')).toBe('<img width=40 src="neu b.png">')
    expect(newImage('assets/x.png', 'x', 'markdown')).toBe('![x](assets/x.png)')
    expect(newImage('assets/x%20y.png', 'x y', 'html')).toBe('<img src="assets/x%20y.png" alt="x y" />')
  })
  it('YAML values', () => {
    const src = '---\ntitle: x\ntypora-copy-images-to: ./img\ntypora-root-url: "../s"\n---\n# h\n'
    expect(yamlValue(src, 'typora-copy-images-to')).toBe('./img')
    expect(yamlValue(src, 'typora-root-url')).toBe('../s')
    expect(yamlValue('# h\n', 'typora-root-url')).toBeNull()
  })
})
