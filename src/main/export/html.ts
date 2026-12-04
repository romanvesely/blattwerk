// Whole HTML documents for export: with theme (base + theme + user sheets inline) or without styles.

import { escapeHtml, type Heading, type Rendered } from './markdown'
import { inlineCss, type SheetFiles } from './css'
import { yamlVars } from './variables'
import { language } from '../../i18n'

/** Export-only rules, between base and theme so the theme still wins. */
export const EXPORT_CSS = `#write { min-height: 0; padding-bottom: 40px; white-space: normal; }
#write .md-end-block { white-space: normal; }
#write pre.md-fences { white-space: pre; }
.md-toc-content { display: flex; flex-direction: column; margin: 0; }
.md-toc-item a { text-decoration: none; }
${[2, 3, 4, 5, 6].map((n) => `.md-toc-h${n} { margin-left: ${(n - 1) * 1.2}em; }`).join('\n')}
.md-alert { border-left: 4px solid currentColor; padding: 0.2em 1em; margin: 1em 0; }
.md-alert-text { font-weight: 600; }
.md-task-list-item { list-style: none; }
.md-task-list-item > input { margin: 0 0.4em 0 -1.4em; }
.math.display { display: block; white-space: pre; overflow-x: auto; font-family: var(--monospace); }
mjx-container[jax="SVG"] { direction: ltr; }
mjx-container[jax="SVG"] > svg { overflow: visible; min-height: 1px; min-width: 1px; }
mjx-container[jax="SVG"][display="true"] { display: block; text-align: center; margin: 1em 0; overflow-x: auto; }
.md-math-block mjx-container[jax="SVG"][display="true"] { margin: 0; }
.md-diagram { margin: 1em 0; text-align: center; }
.md-diagram svg { max-width: 100%; height: auto; }
.footnotes-area { margin-top: 2em; font-size: 0.9em; }
.typora-export-sidebar { display: none; }
@media screen {
  .typora-export-show-outline .typora-export-sidebar {
    display: block; position: fixed; top: 0; bottom: 0; left: 0; width: 260px; overflow: auto;
    box-sizing: border-box; padding: 24px 12px; background: var(--side-bar-bg-color); color: var(--control-text-color);
    border-right: var(--window-border);
  }
  .typora-export-show-outline .typora-export-content { margin-left: 260px; }
  .typora-export-sidebar ul { list-style: none; margin: 0; padding-left: 1em; }
  .typora-export-sidebar > .outline-content > ul { padding-left: 0; }
  .typora-export-sidebar a { color: inherit; text-decoration: none; display: block; padding: 2px 4px; }
}
@media print {
  html, body { background: var(--bg-color); }
  #write { max-width: none; padding: 0; }
  * { font-variant-ligatures: none !important; }
  pre, table, img, .md-math-block, .md-diagram, blockquote { break-inside: avoid; }
  h1, h2, h3, h4, h5, h6 { break-after: avoid; }
}
`

/** Page break before every level-1 heading except a leading one. */
export const PAGE_BREAK_CSS = `@media print {
  #write > h1 { break-before: page; }
  #write > h1:first-child { break-before: auto; }
}
`

export interface HtmlOptions {
  /** null: without styles */
  sheets: SheetFiles | null
  /** extra CSS after the theme (export-specific: page breaks, …) */
  extraCss?: string
  outline?: boolean
  headExtra?: string
  bodyExtra?: string
  /** YAML scalars as <meta name content> */
  meta?: boolean
  /** <base href> (PDF and image render from a temp file) */
  baseHref?: string
  /** <title> when the document has none */
  fallbackTitle?: string
  /** class on <html> (e.g. light/dark) */
  htmlClass?: string
}

/** Nested outline list from flat headings. */
export function outlineHtml(headings: Heading[]): string {
  if (!headings.length) return ''
  let out = ''
  const stack: number[] = []
  for (const h of headings) {
    if (!stack.length || h.level > stack[stack.length - 1]) {
      out += '<ul>'
      stack.push(h.level)
    } else {
      out += '</li>'
      while (stack.length > 1 && h.level < stack[stack.length - 1]) {
        out += '</ul></li>'
        stack.pop()
      }
    }
    out += `<li class="outline-item-wrapper outline-h${h.level}"><div class="outline-item"><a class="outline-label" href="#${escapeHtml(h.id)}">${escapeHtml(h.text)}</a></div>`
  }
  out += '</li>'
  while (stack.length) {
    stack.pop()
    out += stack.length ? '</ul></li>' : '</ul>'
  }
  return out
}

export function buildHtml(doc: Rendered, opts: HtmlOptions): string {
  const title = escapeHtml(doc.title || opts.fallbackTitle || '')
  const head: string[] = ['<meta charset="utf-8">', '<meta name="viewport" content="width=device-width, initial-scale=1">']
  if (opts.baseHref) head.push(`<base href="${escapeHtml(opts.baseHref)}">`)
  head.push(`<title>${title}</title>`)
  if (opts.meta) {
    for (const [k, v] of Object.entries(yamlVars(doc.meta))) head.push(`<meta name="${escapeHtml(k)}" content="${escapeHtml(v)}">`)
  }
  if (opts.sheets) {
    const s = opts.sheets
    const style = (id: string, css: string) => `<style id="${id}">\n${css}\n</style>`
    head.push(style('bg_css', inlineCss(s.base)))
    head.push(style('export_css', EXPORT_CSS))
    if (s.theme) head.push(style('theme_css', inlineCss(s.theme)))
    if (s.baseUser) head.push(style('base_user_css', inlineCss(s.baseUser)))
    if (s.themeUser) head.push(style('theme_user_css', inlineCss(s.themeUser)))
  }
  if (opts.extraCss) head.push(`<style id="export_extra_css">\n${opts.extraCss}</style>`)
  if (opts.headExtra) head.push(opts.headExtra)

  const htmlClass = opts.htmlClass ? ` class="${escapeHtml(opts.htmlClass)}"` : ''
  if (!opts.sheets) {
    return `<!doctype html>\n<html lang="${language()}"${htmlClass}>\n<head>\n${head.join('\n')}\n</head>\n<body>\n${doc.body}${opts.bodyExtra ? opts.bodyExtra + '\n' : ''}</body>\n</html>\n`
  }
  const outline = opts.outline && doc.headings.length
  const bodyClass = 'typora-export' + (outline ? ' typora-export-show-outline' : '')
  const sidebar = outline ? `<div class="typora-export-sidebar"><div class="outline-content">${outlineHtml(doc.headings)}</div></div>\n` : ''
  return (
    `<!doctype html>\n<html lang="${language()}"${htmlClass}>\n<head>\n${head.join('\n')}\n</head>\n` +
    `<body class="${bodyClass}">\n${sidebar}<div class="typora-export-content">\n<div id="write">\n${doc.body}</div>\n</div>\n` +
    (opts.bodyExtra ? opts.bodyExtra + '\n' : '') +
    '</body>\n</html>\n'
  )
}
