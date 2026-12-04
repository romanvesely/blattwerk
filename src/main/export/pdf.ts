// PDF parts that do not need Electron: print options, header/footer templates,
// bookmarks and metadata written with pdf-lib.
//
// Bookmarks: Chromium is asked for its own outline (tagged PDF) only to learn where each
// heading landed (page and height). That outline is then replaced by ours, built from the
// markdown headings, so titles and nesting do not depend on Chromium.

import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFNull, PDFNumber, PDFRef, PDFString } from 'pdf-lib'
import { escapeHtml, type Heading } from './markdown'
import { expandVars, type Vars } from './variables'
import type { ExportEntry, HeaderFooter, Margins } from './settings'
import { t } from '../../i18n'

const MM_PER_INCH = 25.4
type NamedPaper = 'A3' | 'A4' | 'A5' | 'Letter' | 'Legal' | 'Tabloid'
const NAMED_PAPER = new Set<string>(['A3', 'A4', 'A5', 'Letter', 'Legal', 'Tabloid'])

/** Options for webContents.printToPDF (sizes in inches). */
export interface PrintOptions {
  pageSize: NamedPaper | { width: number; height: number }
  landscape: boolean
  margins: { top: number; right: number; bottom: number; left: number }
  printBackground: boolean
  displayHeaderFooter: boolean
  headerTemplate: string
  footerTemplate: string
  generateTaggedPDF: boolean
  generateDocumentOutline: boolean
}

const hasContent = (hf?: HeaderFooter) => !!hf && !!(hf.left || hf.center || hf.right)

/**
 * Header/footer template for printToPDF. ${pageNo} and ${pageCount} become Chromium's page
 * counters, every other variable is inserted as escaped text; the template text itself may hold HTML.
 */
export function headerFooterTemplate(hf: HeaderFooter | undefined, vars: Vars, margins: Margins): string {
  if (!hasContent(hf)) return '<span></span>'
  const fill = (t: string) =>
    expandVars(t, { ...vars, pageNo: '', pageCount: '' }, (v, name) =>
      name === 'pageNo' ? '<span class="pageNumber"></span>' : name === 'pageCount' ? '<span class="totalPages"></span>' : escapeHtml(v),
    )
  const cell = (t: string, align: string) => `<div style="flex:1;text-align:${align};overflow:hidden;white-space:nowrap;text-overflow:ellipsis">${fill(t)}</div>`
  return (
    `<div style="width:100%;display:flex;gap:8px;font-size:8pt;color:#777;font-family:sans-serif;` +
    `padding:0 ${margins.right}mm 0 ${margins.left}mm;-webkit-print-color-adjust:exact">` +
    cell(hf!.left, 'left') + cell(hf!.center, 'center') + cell(hf!.right, 'right') + '</div>'
  )
}

export function printOptions(e: ExportEntry, vars: Vars): PrintOptions {
  const m = e.margins ?? { top: 18, right: 18, bottom: 18, left: 18 }
  const inch = (mm: number) => Math.max(0, mm) / MM_PER_INCH
  const paper = e.paper ?? 'A4'
  const pageSize =
    paper === 'custom' && e.paperSize ? { width: inch(e.paperSize.width), height: inch(e.paperSize.height) } : NAMED_PAPER.has(paper) ? (paper as NamedPaper) : 'A4'
  const show = hasContent(e.header) || hasContent(e.footer)
  return {
    pageSize,
    landscape: !!e.landscape,
    margins: { top: inch(m.top), right: inch(m.right), bottom: inch(m.bottom), left: inch(m.left) },
    printBackground: true,
    displayHeaderFooter: show,
    headerTemplate: headerFooterTemplate(e.header, vars, m),
    footerTemplate: headerFooterTemplate(e.footer, vars, m),
    generateTaggedPDF: e.bookmarks !== false,
    generateDocumentOutline: e.bookmarks !== false,
  }
}

interface Spot {
  title: string
  page: PDFRef
  /** destination array as Chromium wrote it */
  dest: PDFArray
}

function textOf(v: unknown): string {
  if (v instanceof PDFHexString || v instanceof PDFString) return v.decodeText()
  return ''
}

/** Chromium's outline entries in document order. */
function readOutline(pdf: PDFDocument): Spot[] {
  const root = pdf.catalog.lookupMaybe(PDFName.of('Outlines'), PDFDict)
  const out: Spot[] = []
  const walk = (ref: unknown) => {
    while (ref instanceof PDFRef) {
      const d = pdf.context.lookup(ref, PDFDict)
      const dest = d.lookupMaybe(PDFName.of('Dest'), PDFArray)
      const page = dest?.get(0)
      if (dest && page instanceof PDFRef) out.push({ title: textOf(d.lookup(PDFName.of('Title'))), page, dest })
      walk(d.get(PDFName.of('First')))
      ref = d.get(PDFName.of('Next'))
    }
  }
  if (root) walk(root.get(PDFName.of('First')))
  return out
}

// Chromium drops the space where a heading wraps ("viel mehr" becomes "vielmehr"): compare without whitespace
const norm = (s: string) => s.replace(/\s+/g, '')

/** Pairs our headings with Chromium's spots by title, in order; headings it lacks are skipped. */
function matchSpots(headings: Heading[], spots: Spot[]): (Spot | null)[] {
  let j = 0
  return headings.map((h) => {
    for (let k = j; k < spots.length; k++) {
      if (norm(spots[k].title) === norm(h.text)) {
        j = k + 1
        return spots[k]
      }
    }
    return null
  })
}

interface Node {
  title: string
  dest: PDFArray
  level: number
  children: Node[]
  ref?: PDFRef
}

function tree(items: { title: string; dest: PDFArray; level: number }[]): Node[] {
  const root: Node[] = []
  const stack: Node[] = []
  for (const it of items) {
    const node: Node = { ...it, children: [] }
    while (stack.length && stack[stack.length - 1].level >= it.level) stack.pop()
    ;(stack.length ? stack[stack.length - 1].children : root).push(node)
    stack.push(node)
  }
  return root
}

function count(nodes: Node[]): number {
  return nodes.reduce((n, c) => n + 1 + count(c.children), 0)
}

function writeOutline(pdf: PDFDocument, nodes: Node[]) {
  const ctx = pdf.context
  const rootRef = ctx.nextRef()
  const place = (list: Node[], parent: PDFRef) => {
    for (const n of list) n.ref = ctx.nextRef()
    list.forEach((n, i) => {
      const d = ctx.obj({}) as PDFDict
      d.set(PDFName.of('Title'), PDFHexString.fromText(n.title))
      d.set(PDFName.of('Parent'), parent)
      d.set(PDFName.of('Dest'), n.dest)
      if (i > 0) d.set(PDFName.of('Prev'), list[i - 1].ref!)
      if (i < list.length - 1) d.set(PDFName.of('Next'), list[i + 1].ref!)
      if (n.children.length) {
        place(n.children, n.ref!)
        d.set(PDFName.of('First'), n.children[0].ref!)
        d.set(PDFName.of('Last'), n.children[n.children.length - 1].ref!)
        d.set(PDFName.of('Count'), PDFNumber.of(count(n.children)))
      }
      ctx.assign(n.ref!, d)
    })
  }
  const root = ctx.obj({ Type: 'Outlines' }) as PDFDict
  if (nodes.length) {
    place(nodes, rootRef)
    root.set(PDFName.of('First'), nodes[0].ref!)
    root.set(PDFName.of('Last'), nodes[nodes.length - 1].ref!)
    root.set(PDFName.of('Count'), PDFNumber.of(count(nodes)))
  }
  ctx.assign(rootRef, root)
  pdf.catalog.set(PDFName.of('Outlines'), rootRef)
  pdf.catalog.set(PDFName.of('PageMode'), PDFName.of('UseOutlines'))
}

export interface FinishOptions {
  headings: Heading[]
  bookmarks: boolean
  meta: Record<string, unknown>
  title: string
  now?: Date
}

const metaText = (v: unknown) => (typeof v === 'string' || typeof v === 'number' ? String(v) : '')
const metaList = (v: unknown) => (Array.isArray(v) ? v.map(String) : typeof v === 'string' ? v.split(/\s*,\s*/).filter(Boolean) : [])

/** Replaces Chromium's outline by ours (or drops it) and sets metadata from YAML. */
export async function finishPdf(buf: Uint8Array, o: FinishOptions): Promise<{ pdf: Uint8Array; warnings: string[] }> {
  const pdf = await PDFDocument.load(buf, { updateMetadata: false })
  const warnings: string[] = []
  const spots = readOutline(pdf)
  pdf.catalog.delete(PDFName.of('Outlines'))
  if (o.bookmarks && o.headings.length) {
    const matched = matchSpots(o.headings, spots)
    const items = o.headings.flatMap((h, i) => {
      const s = matched[i]
      return s ? [{ title: h.text, dest: pdf.context.obj([s.page, PDFName.of('XYZ'), s.dest.get(2) ?? PDFNull, s.dest.get(3) ?? PDFNull, PDFNull]) as PDFArray, level: h.level }] : []
    })
    if (items.length < o.headings.length) warnings.push(t('errors.bookmarksIncomplete'))
    if (items.length) writeOutline(pdf, tree(items))
  }
  const m = o.meta
  if (o.title) pdf.setTitle(o.title)
  if (metaText(m.author)) pdf.setAuthor(metaText(m.author))
  const subject = metaText(m.subject) || metaText(m.description)
  if (subject) pdf.setSubject(subject)
  const keywords = metaList(m.keywords).length ? metaList(m.keywords) : metaList(m.tags)
  if (keywords.length) pdf.setKeywords(keywords)
  pdf.setCreator('blattwerk')
  pdf.setProducer('blattwerk')
  const now = o.now ?? new Date()
  pdf.setCreationDate(now)
  pdf.setModificationDate(now)
  if (typeof m.lang === 'string') pdf.setLanguage(m.lang)
  return { pdf: await pdf.save(), warnings }
}

/** Page index of every bookmark, in outline order (for tests and checks). */
export async function bookmarks(buf: Uint8Array): Promise<{ title: string; page: number; depth: number }[]> {
  const pdf = await PDFDocument.load(buf)
  const pages = pdf.getPages().map((p) => p.ref.toString())
  const out: { title: string; page: number; depth: number }[] = []
  const root = pdf.catalog.lookupMaybe(PDFName.of('Outlines'), PDFDict)
  const walk = (ref: unknown, depth: number) => {
    while (ref instanceof PDFRef) {
      const d = pdf.context.lookup(ref, PDFDict)
      const page = d.lookupMaybe(PDFName.of('Dest'), PDFArray)?.get(0)
      out.push({ title: textOf(d.lookup(PDFName.of('Title'))), page: page ? pages.indexOf(page.toString()) : -1, depth })
      walk(d.get(PDFName.of('First')), depth + 1)
      ref = d.get(PDFName.of('Next'))
    }
  }
  if (root) walk(root.get(PDFName.of('First')), 0)
  return out
}
