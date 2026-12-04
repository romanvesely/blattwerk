// Image syntax as text: Markdown `![alt](dest "title")` and HTML `<img …>`. Reading the parts,
// writing new images, switching between both forms, zoom and width, a new destination.
// Pure (no DOM), used by the editor, the renderer and tests.

export interface ImageParts {
  kind: 'md' | 'html'
  /** destination as written (escapes and <…> included) */
  dest: string
  alt: string
  title: string
  /** HTML attributes besides src, alt, title (lower-case names, values unescaped) */
  attrs: [string, string][]
}

/** Value of `key` in a YAML header at the very start of `source` (one line, quotes removed). */
export function yamlValue(source: string, key: string): string | null {
  const m = /^---[ \t]*\r?\n([\s\S]*?)\r?\n(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/.exec(source)
  if (!m) return null
  const esc = key.replace(/[-.]/g, '\\$&')
  const line = new RegExp(`^${esc}:[ \\t]*(.*?)[ \\t]*$`, 'm').exec(m[1])
  if (!line) return null
  return line[1].replace(/^(['"])(.*)\1$/, '$2') || null
}

/** Parts of an inline Markdown image; null for reference images and anything else. */
export function mdImage(text: string): (ImageParts & { destFrom: number; destTo: number }) | null {
  if (!text.startsWith('![')) return null
  // label: balanced brackets, backslash escapes
  let i = 2
  let depth = 1
  for (; i < text.length; i++) {
    const c = text[i]
    if (c === '\\') i++
    else if (c === '[') depth++
    else if (c === ']' && --depth === 0) break
  }
  if (depth !== 0 || text[i + 1] !== '(') return null
  const alt = text.slice(2, i)
  let p = i + 2
  while (/[ \t\n]/.test(text[p] ?? '')) p++
  const destFrom = p
  if (text[p] === '<') {
    while (p < text.length && text[p] !== '>' && text[p] !== '\n') p += text[p] === '\\' ? 2 : 1
    if (text[p] !== '>') return null
    p++
  } else {
    let paren = 0
    for (; p < text.length; p++) {
      const c = text[p]
      if (c === '\\') {
        p++
        continue
      }
      if (/[\s\x00-\x1f]/.test(c)) break
      if (c === '(') paren++
      else if (c === ')') {
        if (paren === 0) break
        paren--
      }
    }
  }
  const destTo = p
  let rest = text.slice(destTo).trim()
  if (!rest.endsWith(')')) return null
  rest = rest.slice(0, -1).trim()
  let title = ''
  const t = /^(["'(])([\s\S]*)["')]$/.exec(rest)
  if (t) title = t[2]
  else if (rest) return null
  return { kind: 'md', dest: text.slice(destFrom, destTo), alt, title, attrs: [], destFrom, destTo }
}

const ATTR = /([^\s"'>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g

const unescapeHtml = (s: string) =>
  s.replace(/&(quot|amp|lt|gt|#39|apos);/g, (_m, e) => ({ quot: '"', amp: '&', lt: '<', gt: '>', '#39': "'", apos: "'" })[e as string]!)
export const escapeAttr = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')

/** Attributes of an `<img …>` tag (names lower-case); null for other text. */
export function htmlImgAttrs(tag: string): Map<string, string> | null {
  const m = /^<img(\s[^>]*)?\/?>$/i.exec(tag.trim())
  if (!m) return null
  const out = new Map<string, string>()
  const body = (m[1] ?? '').replace(/\/\s*$/, '')
  for (const a of body.matchAll(ATTR)) out.set(a[1].toLowerCase(), unescapeHtml(a[2] ?? a[3] ?? a[4] ?? ''))
  return out
}

export function htmlImage(tag: string): ImageParts | null {
  const a = htmlImgAttrs(tag)
  if (!a) return null
  const attrs = [...a].filter(([k]) => k !== 'src' && k !== 'alt' && k !== 'title')
  return { kind: 'html', dest: a.get('src') ?? '', alt: a.get('alt') ?? '', title: a.get('title') ?? '', attrs }
}

export const imageParts = (text: string): ImageParts | null => mdImage(text) ?? htmlImage(text)

/** `zoom:50%` from a style attribute, as a number (0.5); null when absent. */
export function styleZoom(style: string | undefined): number | null {
  const m = /(?:^|;)\s*zoom\s*:\s*([\d.]+)(%?)/i.exec(style ?? '')
  if (!m) return null
  const v = parseFloat(m[1])
  return m[2] ? v / 100 : v
}

/** Markdown destination text -> value for an HTML src attribute and back. */
const destToSrc = (dest: string) => (dest.startsWith('<') && dest.endsWith('>') ? dest.slice(1, -1).replace(/\\([<>])/g, '$1') : dest.replace(/\\([()])/g, '$1'))
const srcToDest = (src: string) => (/[\s<>]/.test(src) || /[()]/.test(src) ? '<' + src.replace(/[<>]/g, (c) => '\\' + c) + '>' : src)
const titlePart = (title: string) => (title ? ` "${title.replace(/"/g, '\\"')}"` : '')

export function writeImage(p: ImageParts): string {
  if (p.kind === 'md') return `![${p.alt}](${p.dest}${titlePart(p.title)})`
  const attrs: [string, string][] = [['src', destToSrc(p.dest)], ['alt', p.alt]]
  if (p.title) attrs.push(['title', p.title])
  attrs.push(...p.attrs)
  return '<img ' + attrs.map(([k, v]) => `${k}="${escapeAttr(v)}"`).join(' ') + ' />'
}

/** A new image in the chosen syntax. `dest` is a ready Markdown destination. */
export const newImage = (dest: string, alt: string, syntax: 'markdown' | 'html') =>
  writeImage({ kind: syntax === 'html' ? 'html' : 'md', dest, alt, title: '', attrs: [] })

/** Switches between `![]()` and `<img>`; extra HTML attributes (size) are dropped on the way to Markdown. */
export function toggleSyntax(text: string): string | null {
  const p = imageParts(text)
  if (!p) return null
  if (p.kind === 'md') return writeImage({ ...p, kind: 'html' })
  return writeImage({ ...p, kind: 'md', dest: srcToDest(p.dest), attrs: [] })
}

/** Sets the zoom (`style="zoom:50%;"`); null removes it, and an image without other attributes returns to Markdown. */
export function setZoom(text: string, percent: number | null): string | null {
  const p = imageParts(text)
  if (!p) return null
  const attrs = p.attrs.filter(([k]) => k !== 'style' && k !== 'width' && k !== 'height')
  const style = (p.attrs.find(([k]) => k === 'style')?.[1] ?? '').replace(/(?:^|;)\s*zoom\s*:[^;]*;?/i, '').trim()
  if (style) attrs.push(['style', style])
  if (percent !== null) {
    const zoom = `zoom:${Math.round(percent)}%;`
    const i = attrs.findIndex(([k]) => k === 'style')
    if (i >= 0) attrs[i] = ['style', zoom + ' ' + attrs[i][1]]
    else attrs.push(['style', zoom])
  }
  const dest = p.kind === 'md' ? p.dest : srcToDest(p.dest)
  if (percent === null && !attrs.length) return writeImage({ ...p, kind: 'md', dest, attrs: [] })
  return writeImage({ ...p, kind: 'html', dest, attrs })
}

/** Same image with a new destination (a ready Markdown destination). */
export function withDest(text: string, dest: string): string | null {
  const md = mdImage(text)
  if (md) return text.slice(0, md.destFrom) + dest + text.slice(md.destTo)
  const p = htmlImage(text)
  if (!p) return null
  // keep the tag as written, only the src value changes
  const src = escapeAttr(destToSrc(dest))
  const re = /(\ssrc\s*=\s*)(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+)/i
  return re.test(text) ? text.replace(re, `$1"${src}"`) : text.replace(/^<img/i, `<img src="${src}"`)
}

/** Destination of the image text as a plain path or URL (no <…>, HTML unescaped). */
export const plainDest = (p: ImageParts) => (p.kind === 'md' ? destToSrc(p.dest) : p.dest)
