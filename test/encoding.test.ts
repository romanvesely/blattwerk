import { describe, it, expect } from 'vitest'
import iconv from 'iconv-lite'
import { decodeText, detectEncoding, encodeText, eolOf, textForSave } from '../src/main/document/encoding'

describe('Encoding', () => {
  it('Windows-1252: detected, read and written back byte for byte', () => {
    const text = '# Überschrift\r\n\r\nGrüße aus Köln – „Anführungszeichen“ für 5 € … ß, é, ñ.\r\n'
    const bytes = iconv.encode(text, 'windows-1252')
    const meta = detectEncoding(bytes)
    expect(meta).toEqual({ encoding: 'windows-1252', bom: false })
    const decoded = decodeText(bytes, meta)
    expect(decoded).toBe(text)
    expect(encodeText(decoded, meta).equals(bytes)).toBe(true)
  })

  it('all bytes 0x00–0xFF survive Windows-1252 there and back', () => {
    const bytes = Buffer.from(Array.from({ length: 256 }, (_, i) => i))
    const meta = { encoding: 'windows-1252', bom: false }
    expect(encodeText(decodeText(bytes, meta), meta).equals(bytes)).toBe(true)
  })

  it('UTF-8 with and without BOM, UTF-16 with BOM', () => {
    const plain = Buffer.from('Grüße\n', 'utf8')
    expect(detectEncoding(plain)).toEqual({ encoding: 'utf-8', bom: false })
    const withBom = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), plain])
    const m = detectEncoding(withBom)
    expect(m).toEqual({ encoding: 'utf-8', bom: true })
    expect(decodeText(withBom, m)).toBe('Grüße\n')
    expect(encodeText('Grüße\n', m).equals(withBom)).toBe(true)
    const u16 = iconv.encode('Grüße\n', 'utf-16le', { addBOM: true })
    const m16 = detectEncoding(u16)
    expect(m16).toEqual({ encoding: 'utf-16le', bom: true })
    expect(encodeText(decodeText(u16, m16), m16).equals(u16)).toBe(true)
  })

  it('plain ASCII counts as UTF-8', () => {
    expect(detectEncoding(Buffer.from('abc\n'))).toEqual({ encoding: 'utf-8', bom: false })
  })
})

describe('Line endings and final line break', () => {
  it('converts only when chosen', () => {
    expect(textForSave('a\r\nb\n', null, false)).toBe('a\r\nb\n')
    expect(textForSave('a\r\nb\n', 'lf', false)).toBe('a\nb\n')
    expect(textForSave('a\nb\r\nc', 'crlf', false)).toBe('a\r\nb\r\nc')
  })
  it('final line break in the file\'s style, never twice, not for an empty file', () => {
    expect(textForSave('a\nb', null, true)).toBe('a\nb\n')
    expect(textForSave('a\r\nb', null, true)).toBe('a\r\nb\r\n')
    expect(textForSave('a\n', null, true)).toBe('a\n')
    expect(textForSave('', null, true)).toBe('')
    expect(textForSave('a', 'crlf', true)).toBe('a\r\n')
  })
  it('detects the style from the first line', () => {
    expect(eolOf('a\r\nb\n')).toBe('crlf')
    expect(eolOf('a\nb\r\n')).toBe('lf')
    expect(eolOf('a')).toBe('lf')
  })
})
