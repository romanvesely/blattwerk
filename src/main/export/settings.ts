// Export settings: key `export` in settings.json in the settings folder (main/app-dirs.ts). Other keys stay untouched.

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { t } from '../../i18n'

export type ExportType = 'pdf' | 'html' | 'html-plain' | 'image' | 'pandoc' | 'custom'
export type Paper = 'A3' | 'A4' | 'A5' | 'Letter' | 'Legal' | 'Tabloid' | 'custom'

export interface HeaderFooter {
  left: string
  center: string
  right: string
}

export interface Margins {
  top: number
  right: number
  bottom: number
  left: number
}

/** One entry of the export list. Fields not used by its type are ignored. */
export interface ExportEntry {
  id: string
  name: string
  type: ExportType
  /** file extension without dot */
  extension: string
  /** theme name for html/pdf/image; '' = the current one */
  theme?: string
  // html
  outline?: boolean
  headExtra?: string
  bodyExtra?: string
  meta?: boolean
  // pdf
  paper?: Paper
  /** paper size in mm when paper = 'custom' */
  paperSize?: { width: number; height: number }
  landscape?: boolean
  /** mm */
  margins?: Margins
  header?: HeaderFooter
  footer?: HeaderFooter
  pageBreakH1?: boolean
  bookmarks?: boolean
  // image
  width?: number
  quality?: 'medium' | 'high' | 'best'
  // pandoc
  format?: string
  referenceDoc?: string
  css?: string
  chapterLevel?: number
  cover?: string
  pdfEngine?: string
  template?: string
  extraArgs?: string
  // custom command
  command?: string
  showOutput?: boolean
  // all
  saveDialog?: boolean
  after?: 'none' | 'folder' | 'file' | 'command'
  afterCommand?: string
}

export interface LastExport {
  entryId: string
  outputPath: string
}

export interface ExportSettings {
  entries: ExportEntry[]
  /** '' = search PATH */
  pandocPath: string
  folder: { mode: 'beside' | 'custom'; path: string }
  /** YAML key `export` overrides entry fields */
  yamlOverrides: boolean
  /** last export per document path ('' for unsaved documents) */
  last: Record<string, LastExport>
}

const hf = (left = '', center = '', right = ''): HeaderFooter => ({ left, center, right })

// names in the UI language are getters: read when an entry is created or shown, not at import
export const DEFAULT_ENTRIES: ExportEntry[] = [
  {
    id: 'pdf', name: 'PDF', type: 'pdf', extension: 'pdf', theme: '', paper: 'A4', landscape: false,
    margins: { top: 18, right: 18, bottom: 18, left: 18 }, header: hf(), footer: hf('', '${pageNo} / ${pageCount}', ''),
    pageBreakH1: false, bookmarks: true, headExtra: '', bodyExtra: '',
  },
  { id: 'html', name: 'HTML', type: 'html', extension: 'html', theme: '', outline: false, headExtra: '', bodyExtra: '', meta: true },
  { id: 'html-plain', get name() { return t('export.entry.htmlPlain') }, type: 'html-plain', extension: 'html', headExtra: '', bodyExtra: '', meta: true },
  { id: 'image', get name() { return t('export.entry.image') }, type: 'image', extension: 'png', theme: '', width: 800, quality: 'high' },
  { id: 'docx', name: 'Word (.docx)', type: 'pandoc', format: 'docx', extension: 'docx', referenceDoc: '' },
  { id: 'odt', name: 'OpenOffice (.odt)', type: 'pandoc', format: 'odt', extension: 'odt', referenceDoc: '' },
  { id: 'rtf', name: 'RTF', type: 'pandoc', format: 'rtf', extension: 'rtf' },
  { id: 'epub', name: 'Epub', type: 'pandoc', format: 'epub', extension: 'epub', css: '', chapterLevel: 1, cover: '' },
  { id: 'latex', name: 'LaTeX', type: 'pandoc', format: 'latex', extension: 'tex', template: '' },
  { id: 'mediawiki', name: 'MediaWiki', type: 'pandoc', format: 'mediawiki', extension: 'wiki' },
  { id: 'rst', name: 'reStructuredText', type: 'pandoc', format: 'rst', extension: 'rst' },
  { id: 'textile', name: 'Textile', type: 'pandoc', format: 'textile', extension: 'textile' },
  { id: 'opml', name: 'OPML', type: 'pandoc', format: 'opml', extension: 'opml' },
  { id: 'pdf-latex', name: 'PDF (LaTeX)', type: 'pandoc', format: 'pdf', extension: 'pdf', pdfEngine: 'xelatex', template: '' },
]

export const DEFAULT_SETTINGS: ExportSettings = {
  entries: DEFAULT_ENTRIES,
  pandocPath: '',
  folder: { mode: 'beside', path: '' },
  yamlOverrides: true,
  last: {},
}

/** Templates for "Add": every type with sensible fields. */
export const TEMPLATES: ExportEntry[] = [
  ...DEFAULT_ENTRIES.filter((e) => ['pdf', 'html', 'html-plain', 'image'].includes(e.id)),
  { id: 'pandoc', get name() { return t('export.entry.pandoc') }, type: 'pandoc', format: 'html5', extension: 'html', extraArgs: '' },
  { id: 'custom', get name() { return t('export.entry.custom') }, type: 'custom', extension: 'txt', command: '', showOutput: false },
]

function readAll(file: string): Record<string, unknown> {
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    return {}
  }
}

export function loadExportSettings(file: string): ExportSettings {
  const raw = (readAll(file).export ?? {}) as Partial<ExportSettings>
  const entries = Array.isArray(raw.entries) && raw.entries.length ? raw.entries : DEFAULT_ENTRIES
  return {
    entries: entries.map((e) => ({ ...(DEFAULT_ENTRIES.find((d) => d.id === e.id) ?? {}), ...e })),
    pandocPath: raw.pandocPath ?? '',
    folder: { ...DEFAULT_SETTINGS.folder, ...raw.folder },
    yamlOverrides: raw.yamlOverrides ?? true,
    last: raw.last ?? {},
  }
}

/** Replaces only the `export` key; written atomically. */
export function saveExportSettings(file: string, s: ExportSettings) {
  const all = { ...readAll(file), export: s }
  if (!existsSync(dirname(file))) mkdirSync(dirname(file), { recursive: true })
  const tmp = file + '.export.tmp'
  writeFileSync(tmp, JSON.stringify(all, null, 2) + '\n')
  renameSync(tmp, file)
}

// --- export list management ---

export function newId(entries: ExportEntry[], base: string) {
  let id = base
  for (let n = 2; entries.some((e) => e.id === id); n++) id = `${base}-${n}`
  return id
}

export function addEntry(entries: ExportEntry[], template: ExportEntry, name?: string): ExportEntry[] {
  const e = { ...structuredClone(template), id: newId(entries, template.id), name: name ?? template.name }
  return [...entries, e]
}

export function renameEntry(entries: ExportEntry[], id: string, name: string): ExportEntry[] {
  return entries.map((e) => (e.id === id ? { ...e, name: name.trim() || e.name } : e))
}

export function removeEntry(entries: ExportEntry[], id: string): ExportEntry[] {
  return entries.filter((e) => e.id !== id)
}

/** Moves an entry up (-1) or down (+1); at the ends nothing changes. */
export function moveEntry(entries: ExportEntry[], id: string, by: -1 | 1): ExportEntry[] {
  const i = entries.findIndex((e) => e.id === id)
  const j = i + by
  if (i < 0 || j < 0 || j >= entries.length) return entries
  const out = entries.slice()
  ;[out[i], out[j]] = [out[j], out[i]]
  return out
}

// --- YAML overrides ---

/**
 * YAML key `export`: scalar keys apply to every entry, an object under the entry's id or type
 * applies to that entry only (id wins over type). Unknown fields are ignored.
 *
 *   export:
 *     theme: blattwerk
 *     pdf: { paper: A5, pageBreakH1: true }
 */
export function applyYamlOverrides(entry: ExportEntry, meta: Record<string, unknown>): ExportEntry {
  const o = meta.export
  if (!o || typeof o !== 'object' || Array.isArray(o)) return entry
  const all = o as Record<string, unknown>
  const fields = (src: unknown) =>
    src && typeof src === 'object' && !Array.isArray(src)
      ? Object.fromEntries(Object.entries(src).filter(([k]) => OVERRIDABLE.has(k)))
      : {}
  const common = Object.fromEntries(Object.entries(all).filter(([k]) => OVERRIDABLE.has(k)))
  const merged: Record<string, unknown> = { ...entry }
  for (const part of [common, fields(all[entry.type]), fields(all[entry.id])]) {
    for (const [k, v] of Object.entries(part)) {
      const cur = merged[k]
      merged[k] = cur && typeof cur === 'object' && v && typeof v === 'object' ? { ...cur, ...v } : v
    }
  }
  return merged as unknown as ExportEntry
}

// fields a document may set; commands, the PDF engine and extra Pandoc arguments are left out
// on purpose: opening someone else's file and exporting it must not run programs
const OVERRIDABLE = new Set([
  'name', 'extension', 'theme', 'outline', 'headExtra', 'bodyExtra', 'meta', 'paper', 'paperSize', 'landscape', 'margins',
  'header', 'footer', 'pageBreakH1', 'bookmarks', 'width', 'quality', 'format', 'referenceDoc', 'css', 'chapterLevel',
  'cover', 'template', 'saveDialog',
])
