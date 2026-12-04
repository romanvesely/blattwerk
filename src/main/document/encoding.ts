// Character encoding of documents and the text written on save (line endings,
// final line break). Pure functions, no Electron: also used by the unit tests.

import iconv from 'iconv-lite'
import jschardet from 'jschardet'
import { t } from '../../i18n'

export interface DocMeta {
  /** iconv-lite name, lower case ("utf-8", "windows-1252", …) */
  encoding: string
  /** the file starts with a byte order mark (kept on save) */
  bom: boolean
  /** convert all line endings on save; null keeps what the editor writes */
  eol: 'lf' | 'crlf' | null
}

export const DEFAULT_META: DocMeta = { encoding: 'utf-8', bom: false, eol: null }

type EncodingGroup =
  | 'unicode' | 'westernEuropean' | 'centralEuropean' | 'cyrillic' | 'greek' | 'turkish'
  | 'japanese' | 'chineseSimplified' | 'chineseTraditional' | 'korean'

/** Encodings offered for "Reopen with Encoding": name, group (text menu.encoding.<group>), code. */
export const ENCODINGS: [name: string, group: EncodingGroup, code: string][] = [
  ['utf-8', 'unicode', 'UTF-8'],
  ['utf-16le', 'unicode', 'UTF-16 LE'],
  ['utf-16be', 'unicode', 'UTF-16 BE'],
  ['windows-1252', 'westernEuropean', 'Windows-1252'],
  ['iso-8859-1', 'westernEuropean', 'ISO-8859-1'],
  ['iso-8859-15', 'westernEuropean', 'ISO-8859-15'],
  ['windows-1250', 'centralEuropean', 'Windows-1250'],
  ['iso-8859-2', 'centralEuropean', 'ISO-8859-2'],
  ['windows-1251', 'cyrillic', 'Windows-1251'],
  ['koi8-r', 'cyrillic', 'KOI8-R'],
  ['windows-1253', 'greek', 'Windows-1253'],
  ['windows-1254', 'turkish', 'Windows-1254'],
  ['shift_jis', 'japanese', 'Shift_JIS'],
  ['euc-jp', 'japanese', 'EUC-JP'],
  ['gb18030', 'chineseSimplified', 'GB18030'],
  ['big5', 'chineseTraditional', 'Big5'],
  ['euc-kr', 'korean', 'EUC-KR'],
]

/** Menu label of an encoding: "Western European (Windows-1252)". */
export function encodingLabel(name: string): string {
  const e = ENCODINGS.find((x) => x[0] === name)
  return e ? `${t(`menu.encoding.${e[1]}`)} (${e[2]})` : name
}

const isUtf8 = (buf: Uint8Array) => {
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(buf)
    return true
  } catch {
    return false
  }
}

/** Guess the encoding: BOM, then valid UTF-8, then jschardet; Windows-1252 when nothing fits. */
export function detectEncoding(buf: Buffer): Pick<DocMeta, 'encoding' | 'bom'> {
  if (buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) return { encoding: 'utf-8', bom: true }
  if (buf[0] === 0xff && buf[1] === 0xfe) return { encoding: 'utf-16le', bom: true }
  if (buf[0] === 0xfe && buf[1] === 0xff) return { encoding: 'utf-16be', bom: true }
  if (isUtf8(buf)) return { encoding: 'utf-8', bom: false }
  const guess = jschardet.detect(buf, { minimumThreshold: 0.2 })
  let enc = (guess.encoding ?? '').toLowerCase()
  // ISO-8859-1 texts are nearly always Windows-1252 (same letters, plus € and typographic quotes)
  if (enc === 'iso-8859-1' || enc === 'ascii' || !enc || !iconv.encodingExists(enc)) enc = 'windows-1252'
  return { encoding: enc, bom: false }
}

// Single-byte encodings where every byte has its own character (WHATWG tables: Windows-1252 maps
// its five unassigned bytes to C1 controls) go through a table, so any file comes back byte for
// byte. iconv-lite would turn unassigned bytes into U+FFFD.
const tables = new Map<string, { chars: string[]; bytes: Map<string, number> } | null>()
function byteTable(enc: string) {
  if (tables.has(enc)) return tables.get(enc)!
  let t: { chars: string[]; bytes: Map<string, number> } | null = null
  try {
    const chars = [...new TextDecoder(enc).decode(Uint8Array.from({ length: 256 }, (_, i) => i))]
    const bytes = new Map(chars.map((c, i) => [c, i]))
    if (chars.length === 256 && bytes.size === 256 && !bytes.has('�')) t = { chars, bytes }
  } catch {
    // not a single-byte encoding the runtime knows
  }
  tables.set(enc, t)
  return t
}

/** Bytes -> text with the given encoding (a matching BOM is dropped). */
export function decodeText(buf: Buffer, meta: Pick<DocMeta, 'encoding' | 'bom'>): string {
  const t = byteTable(meta.encoding)
  if (t) return Array.from(buf, (b) => t.chars[b]).join('')
  return iconv.decode(buf, meta.encoding, { stripBOM: true })
}

/** Text -> bytes in the document's encoding, with its BOM. */
export function encodeText(text: string, meta: Pick<DocMeta, 'encoding' | 'bom'>): Buffer {
  const t = byteTable(meta.encoding)
  if (t) return Buffer.from(Array.from(text, (c) => t.bytes.get(c) ?? iconv.encode(c, meta.encoding)[0] ?? 0x3f))
  return iconv.encode(text, meta.encoding, { addBOM: meta.bom })
}

/** The text to write: line endings converted when chosen, optional final line break. */
export function textForSave(content: string, eol: DocMeta['eol'], finalNewline: boolean): string {
  let s = content
  if (eol === 'lf') s = s.replace(/\r\n/g, '\n')
  else if (eol === 'crlf') s = s.replace(/\r?\n/g, '\r\n')
  if (finalNewline && s && !s.endsWith('\n')) s += s.includes('\r\n') || eol === 'crlf' ? '\r\n' : '\n'
  return s
}

/** Line ending style of a text: the first line ending decides. */
export function eolOf(s: string): 'lf' | 'crlf' {
  const i = s.indexOf('\n')
  return i > 0 && s[i - 1] === '\r' ? 'crlf' : 'lf'
}
