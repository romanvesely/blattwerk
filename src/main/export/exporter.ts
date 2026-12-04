// Runs one export. PDF and image need a page renderer (Electron, see page.ts); everything
// else works in plain Node, so tests can drive it directly.

import { mkdirSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import { renderMarkdown, type Renderers, type Rendered } from './markdown'
import { buildHtml, PAGE_BREAK_CSS } from './html'
import type { SheetFiles } from './css'
import { exportVars, expandVars } from './variables'
import { finishPdf, printOptions, type PrintOptions } from './pdf'
import { checkVersion, exportArgs, requirePandoc, run, runCommand } from './pandoc'
import { applyYamlOverrides, type ExportEntry, type ExportSettings } from './settings'
import { t } from '../../i18n'

export interface PageRenderer {
  /** prints HTML (a file in `dir` is fine) to PDF */
  pdf(html: string, opts: PrintOptions): Promise<Uint8Array>
  /** full-page PNG of HTML at a CSS width and device scale */
  image(html: string, opts: { width: number; scale: number }): Promise<Buffer>
}

export interface ExportJob {
  entry: ExportEntry
  source: string
  docPath: string | null
  outputPath: string
  settings: ExportSettings
  /** sheets for a theme name ('' = current); `print` asks for a light theme */
  sheets(theme: string, print: boolean): SheetFiles | null
  page?: PageRenderer
  renderers?: Partial<Renderers>
  now?: Date
}

export interface ExportResult {
  outputPath: string
  warnings: string[]
  /** command output when the entry asks to show it */
  output?: string
}

const isRemote = (u: string) => /^[a-z][a-z0-9+.-]*:/i.test(u) || u.startsWith('//') || u.startsWith('#')

/** Folder relative image paths start from: document folder, or typora-root-url from YAML. */
export function imageRoot(docPath: string | null, meta: Record<string, unknown>): string | null {
  if (!docPath) return null
  const dir = dirname(docPath)
  const root = meta['typora-root-url']
  return typeof root === 'string' && root ? resolve(dir, root) : dir
}

/** Rewrites relative (and root-relative) image paths so they work from `outDir`. */
export function imageRewriter(root: string | null, docDir: string | null, outDir: string): ((src: string) => string) | undefined {
  if (!root || !docDir) return undefined
  if (root === docDir && resolve(outDir) === resolve(docDir)) return undefined
  return (src) => {
    if (isRemote(src) || src.startsWith('data:')) return src
    let path: string
    try {
      path = decodeURI(src)
    } catch {
      path = src
    }
    const abs = path.startsWith('/') ? join(root, path) : isAbsolute(path) ? path : resolve(root, path)
    const rel = relative(outDir, abs).split(sep).join('/')
    return encodeURI(rel)
  }
}

/** Image paths as file URLs (PDF and image render from a temporary file). */
function fileUrls(root: string | null): ((src: string) => string) | undefined {
  if (!root) return undefined
  return (src) => {
    if (isRemote(src) || src.startsWith('data:')) return src
    let path: string
    try {
      path = decodeURI(src)
    } catch {
      path = src
    }
    return pathToFileURL(path.startsWith('/') ? join(root, path) : resolve(root, path)).href
  }
}

/** Default target: export folder setting or the document's folder, document name with the entry's extension. */
export function defaultOutputPath(docPath: string | null, entry: ExportEntry, s: ExportSettings): string {
  const dir = s.folder.mode === 'custom' && s.folder.path ? s.folder.path : docPath ? dirname(docPath) : homedir()
  const name = docPath ? basename(docPath, extname(docPath)) : t('files.untitled')
  return join(dir, `${name}.${entry.extension.replace(/^\./, '')}`)
}

/** Entry with YAML overrides applied (if enabled). */
export function effectiveEntry(entry: ExportEntry, meta: Record<string, unknown>, s: ExportSettings): ExportEntry {
  return s.yamlOverrides ? applyYamlOverrides(entry, meta) : entry
}

const SCALE = { medium: 1, high: 2, best: 3 } as const

export async function runExport(job: ExportJob): Promise<ExportResult> {
  const { source, docPath, outputPath, settings } = job
  const outDir = dirname(outputPath)
  mkdirSync(outDir, { recursive: true })
  const pre = renderMarkdown(source)
  const entry = effectiveEntry(job.entry, pre.meta, settings)
  const root = imageRoot(docPath, pre.meta)
  const vars = exportVars({ meta: pre.meta, title: pre.title, currentPath: docPath, outputPath, now: job.now })
  const fallbackTitle = docPath ? basename(docPath, extname(docPath)) : t('files.untitled')
  const render = (imageSrc?: (s: string) => string): Rendered =>
    renderMarkdown(source, { renderers: job.renderers, imageSrc })
  const extras = { headExtra: entry.headExtra, bodyExtra: entry.bodyExtra }

  switch (entry.type) {
    case 'html':
    case 'html-plain': {
      const doc = render(imageRewriter(root, docPath && dirname(docPath), outDir))
      const sheets = entry.type === 'html' ? job.sheets(entry.theme ?? '', false) : null
      const html = buildHtml(doc, { sheets, outline: entry.type === 'html' && entry.outline, meta: entry.meta, fallbackTitle, ...extras })
      writeFileSync(outputPath, html)
      return { outputPath, warnings: [] }
    }
    case 'pdf': {
      if (!job.page) throw new Error(t('errors.pdfNeedsWindow'))
      const doc = render(fileUrls(root))
      const html = buildHtml(doc, {
        sheets: job.sheets(entry.theme ?? '', true),
        extraCss: entry.pageBreakH1 ? PAGE_BREAK_CSS : undefined,
        // no <base>: it would turn #anchors (TOC, footnotes) into external links in the PDF
        fallbackTitle,
        ...extras,
      })
      const raw = await job.page.pdf(html, printOptions(entry, vars))
      const { pdf, warnings } = await finishPdf(raw, { headings: doc.headings, bookmarks: entry.bookmarks !== false, meta: doc.meta, title: doc.title || fallbackTitle, now: job.now })
      writeFileSync(outputPath, pdf)
      return { outputPath, warnings }
    }
    case 'image': {
      if (!job.page) throw new Error(t('errors.imageNeedsWindow'))
      const doc = render(fileUrls(root))
      const html = buildHtml(doc, { sheets: job.sheets(entry.theme ?? '', false), baseHref: docPath ? pathToFileURL(dirname(docPath) + '/').href : undefined, fallbackTitle, ...extras })
      const png = await job.page.image(html, { width: entry.width || 800, scale: SCALE[entry.quality ?? 'high'] ?? 2 })
      writeFileSync(outputPath, png)
      return { outputPath, warnings: [] }
    }
    case 'pandoc': {
      const bin = requirePandoc(settings.pandocPath)
      await checkVersion(bin)
      const args = exportArgs(entry, { output: outputPath, resourcePath: root, hasTitle: !!pre.meta.title, title: fallbackTitle })
      const r = await run(bin, args, { input: source, cwd: docPath ? dirname(docPath) : outDir })
      if (r.code !== 0) throw new Error(t('errors.pandocExit', { code: r.code, stderr: r.stderr.trim() }))
      return { outputPath, warnings: r.stderr.trim() ? [r.stderr.trim()] : [] }
    }
    case 'custom': {
      if (!entry.command?.trim()) throw new Error(t('errors.noCommand'))
      const cmd = expandVars(entry.command, vars)
      const r = await runCommand(cmd, { input: source, cwd: docPath ? dirname(docPath) : outDir })
      const output = (r.stdout + (r.stderr ? (r.stdout ? '\n' : '') + r.stderr : '')).trim()
      if (r.code !== 0) throw new Error(t('errors.commandFailed', { code: r.code, output }))
      return { outputPath, warnings: [], output: entry.showOutput ? output : undefined }
    }
  }
}

/** Command to run after the export, with the same variables. */
export function afterCommand(entry: ExportEntry, source: string, docPath: string | null, outputPath: string, now?: Date): string {
  const pre = renderMarkdown(source)
  return expandVars(entry.afterCommand ?? '', exportVars({ meta: pre.meta, title: pre.title, currentPath: docPath, outputPath, now }))
}
