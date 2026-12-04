// Clipboard conversions, without Electron: Markdown of a selection, HTML for the
// clipboard, HTML -> Markdown for Smart Paste, inserting Markdown into the editor.

import TurndownService from 'turndown'
import { tables, strikethrough, taskListItems } from 'turndown-plugin-gfm'
import { Fragment, Slice, type Node } from 'prosemirror-model'
import { TextSelection, type EditorState, type Transaction } from 'prosemirror-state'
import { parse, type Session } from '../../editor/parse'
import { serialize } from '../../editor/serialize'
import { schema } from '../../editor/schema'
import { md } from '../../editor/md'

/** Marks HTML this editor put on the clipboard: pasting it back takes the Markdown instead. */
export const OWN_MARK = 'data-blattwerk-copy'

/** Control characters other than tab and line breaks are dropped from pasted text. */
export const stripControl = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')

/** Markdown of the selected range (whole blocks where the selection covers them). */
export function selectionMarkdown(state: EditorState, session: Session): string {
  const { from, to } = state.selection
  if (from === to) return ''
  const doc = state.doc.cut(from, to)
  // a range inside one text block: its source text as it stands
  const only = doc.childCount === 1 ? doc.firstChild! : null
  if (only?.isTextblock && only.type === state.selection.$from.parent.type && state.selection.$from.sameParent(state.selection.$to)) {
    return state.doc.textBetween(from, to, '\n')
  }
  return serialize(doc, session).replace(/(\r?\n)+$/, '')
}

/** Markdown -> HTML body (same markdown-it base as the editor). */
export const markdownToHtml = (markdown: string) => md.render(markdown)

/** Visible text of rendered Markdown. */
export function markdownToText(markdown: string): string {
  const div = document.createElement('div')
  div.innerHTML = markdownToHtml(markdown)
  // markdown-it's line breaks between tags are not text
  const walker = document.createTreeWalker(div, NodeFilter.SHOW_TEXT)
  const blank: Text[] = []
  while (walker.nextNode()) if (/^\s*\n\s*$/.test(walker.currentNode.nodeValue ?? '') && walker.currentNode.parentElement?.tagName !== 'CODE') blank.push(walker.currentNode as Text)
  for (const t of blank) t.remove()
  // block ends become line breaks
  for (const el of div.querySelectorAll('p, h1, h2, h3, h4, h5, h6, pre, blockquote')) el.append('\n\n')
  for (const el of div.querySelectorAll('li, tr')) el.append('\n')
  for (const el of div.querySelectorAll('ul, ol, table')) el.append('\n')
  for (const el of div.querySelectorAll('td, th')) el.append('\t')
  return (div.textContent ?? '').replace(/\t\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
}

let turndown: TurndownService | null = null
function service() {
  if (turndown) return turndown
  const t = new TurndownService({
    headingStyle: 'atx',
    hr: '---',
    bulletListMarker: '-',
    codeBlockStyle: 'fenced',
    fence: '```',
    emDelimiter: '*',
    strongDelimiter: '**',
    linkStyle: 'inlined',
  })
  t.use([tables, strikethrough, taskListItems])
  t.remove(['script', 'style', 'meta', 'title', 'head'])
  // list items with a single space after the marker, continuation lines indented to the text
  t.addRule('listItem', {
    filter: 'li',
    replacement(content, node, options) {
      const parent = node.parentNode as HTMLElement
      let prefix = options.bulletListMarker + ' '
      if (parent.nodeName === 'OL') {
        const start = Number(parent.getAttribute('start') ?? 1)
        prefix = `${start + Array.prototype.indexOf.call(parent.children, node)}. `
      }
      const body = content.replace(/^\n+/, '').replace(/\n+$/, '\n').replace(/\n/gm, '\n' + ' '.repeat(prefix.length))
      return prefix + body.trimEnd() + (node.nextSibling ? '\n' : '')
    },
  })
  return (turndown = t)
}

/** Smart Paste: HTML -> Markdown (GFM tables, headings kept). */
export function htmlToMarkdown(html: string): string {
  // Chromium wraps clipboard HTML in <html><body><!--StartFragment-->…
  const body = html.replace(/^[\s\S]*?<!--StartFragment-->/, '').replace(/<!--EndFragment-->[\s\S]*$/, '')
  return stripControl(service().turndown(body)).replace(/\n{3,}/g, '\n\n').trim()
}

/** Copy of `n` without links to the source of another session. */
function fresh(n: Node): Node {
  const content: Node[] = []
  n.forEach((c) => content.push(fresh(c)))
  if (n.isText) return n
  const attrs = 'sid' in n.attrs ? { ...n.attrs, sid: null } : n.attrs
  return n.type.create(attrs, Fragment.from(content), n.marks)
}

/** Blocks parsed from Markdown, as new nodes. */
export function markdownBlocks(markdown: string): Fragment {
  const { doc } = parse(markdown)
  const out: Node[] = []
  doc.forEach((b) => out.push(fresh(b)))
  return Fragment.from(out)
}

/**
 * Transaction inserting Markdown at the selection. One paragraph goes in as text (Markdown
 * characters are text in this editor); several blocks are inserted as blocks.
 */
export function insertMarkdown(state: EditorState, markdown: string, session?: Session): Transaction {
  const text = stripControl(markdown).replace(/\r\n?/g, '\n')
  const blocks = markdownBlocks(text)
  const tr = state.tr
  const single = blocks.childCount === 1 && blocks.firstChild!.type === schema.nodes.paragraph
  if (single || state.selection.$from.parent.type.spec.code) return tr.insertText(single ? blocks.firstChild!.textContent : text).scrollIntoView()
  const $from = state.selection.$from
  // an empty paragraph at the cursor gives way to the blocks
  if (state.selection.empty && $from.parent.type === schema.nodes.paragraph && !$from.parent.content.size) tr.replaceWith($from.before(), $from.after(), blocks)
  else tr.replaceSelection(new Slice(blocks, 0, 0))
  // cursor at the end of what was inserted
  const end = tr.mapping.map(state.selection.to)
  const $end = tr.doc.resolve(Math.min(end, tr.doc.content.size))
  const sel = TextSelection.findFrom($end, -1, true)
  if (sel) tr.setSelection(sel)
  // pasted up to the end of the document: remember its last block (no blank line after it on save)
  if (session && tr.doc.lastChild !== state.doc.lastChild) session.pastedEnd = tr.doc.lastChild ?? undefined
  return tr.scrollIntoView()
}

/** The document holds nothing but one empty paragraph. */
export const isEmptyDoc = (doc: Node) => doc.childCount === 1 && doc.firstChild!.type === schema.nodes.paragraph && doc.firstChild!.content.size === 0
