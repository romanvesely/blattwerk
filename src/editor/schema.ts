import { Schema, type DOMOutputSpec } from 'prosemirror-model'
import { metaBlockSpec } from './nodes/meta'
import { footnoteDefSpec } from './nodes/footnote'
import { tocSpec } from './nodes/toc'

// `sid` links a node to its original source (Session.orig). New nodes have sid null.
const sid = { sid: { default: null } }

let cidCounter = 0
export const cid = () => 'n' + ++cidCounter

/** Cell content sits in a span inside th/td; the editor's cell view marks it as focus block. */
const tdSpan = (): DOMOutputSpec => ['span', { cid: cid(), mdtype: 'table_cell', class: 'td-span' }, 0]

export const schema = new Schema({
  nodes: {
    doc: { content: 'block+' },
    text: { group: 'inline' },
    paragraph: {
      group: 'block',
      content: 'text*',
      marks: '',
      // the text is raw markdown: reading the DOM back must keep line breaks and blanks
      whitespace: 'pre',
      attrs: { ...sid },
      toDOM: () => ['p', { cid: cid(), mdtype: 'paragraph', class: 'md-end-block md-p' }, 0],
    },
    heading: {
      group: 'block',
      content: 'text*',
      marks: '',
      whitespace: 'pre',
      // setext: the underline (relative line) for setext headings, else null
      attrs: { ...sid, level: { default: 1 }, setext: { default: null } },
      defining: true,
      toDOM: (n): DOMOutputSpec => [
        'h' + n.attrs.level,
        { cid: cid(), mdtype: 'heading', class: 'md-end-block md-heading' },
        0,
      ],
    },
    blockquote: {
      group: 'block',
      content: 'block+',
      attrs: { ...sid },
      toDOM: () => ['blockquote', { cid: cid(), mdtype: 'blockquote' }, 0],
    },
    bullet_list: {
      group: 'block',
      content: 'list_item+',
      attrs: { ...sid, bullet: { default: '-' }, tight: { default: true } },
      toDOM: (n): DOMOutputSpec => ['ul', { cid: cid(), mdtype: 'list', class: 'ul-list', 'data-mark': n.attrs.bullet }, 0],
    },
    ordered_list: {
      group: 'block',
      content: 'list_item+',
      attrs: { ...sid, start: { default: 1 }, delim: { default: '.' }, tight: { default: true } },
      toDOM: (n): DOMOutputSpec => [
        'ol',
        // start stays empty for lists that begin at 1
        { cid: cid(), mdtype: 'list', class: 'ol-list', start: n.attrs.start === 1 ? '' : String(n.attrs.start) },
        0,
      ],
    },
    list_item: {
      content: 'block+',
      attrs: { ...sid },
      defining: true,
      // task items get their classes and checkbox from decorations (the `[ ]` stays text)
      toDOM: () => ['li', { cid: cid(), mdtype: 'list_item', class: 'md-list-item' }, 0],
    },
    code_block: {
      group: 'block',
      content: 'text*',
      marks: '',
      code: true,
      // fence null = indented code; open/close = original fence lines (relative), kept while info is unchanged
      attrs: { ...sid, info: { default: '' }, fence: { default: '```' }, open: { default: null }, close: { default: null } },
      toDOM: (n): DOMOutputSpec => [
        'pre',
        { cid: cid(), mdtype: 'fences', class: 'md-fences md-end-block', lang: n.attrs.info, spellcheck: 'false' },
        0,
      ],
    },
    // `$$ … $$`: the TeX source is the text; the node view shows the formula (nodes/math.ts)
    math_block: {
      group: 'block',
      content: 'text*',
      marks: '',
      code: true,
      attrs: { ...sid },
      toDOM: (): DOMOutputSpec => ['div', { cid: cid(), mdtype: 'math_block', class: 'mathjax-block md-end-block md-math-block md-rawblock' }, 0],
    },
    horizontal_rule: {
      group: 'block',
      attrs: { ...sid, markup: { default: '---' } },
      toDOM: () => ['div', { cid: cid(), mdtype: 'hr', class: 'md-hr md-end-block', tabindex: '-1', contenteditable: 'false' }, ['hr']],
    },
    // Raw source blocks not modelled yet (HTML blocks, link reference definitions)
    html_block: {
      group: 'block',
      content: 'text*',
      marks: '',
      code: true,
      attrs: { ...sid },
      toDOM: () => ['pre', { cid: cid(), mdtype: 'html_block', class: 'md-html-block md-end-block md-rawblock' }, 0],
    },
    // link reference definitions (one or more lines); decorations split name, address and title
    ref_def: {
      group: 'block',
      content: 'text*',
      marks: '',
      whitespace: 'pre',
      attrs: { ...sid },
      toDOM: () => ['div', { cid: cid(), mdtype: 'def_link', class: 'md-def-link md-end-block' }, 0],
    },
    table: {
      group: 'block',
      content: 'table_head table_body',
      attrs: { ...sid },
      isolating: true,
      toDOM: () => ['figure', { cid: cid(), mdtype: 'table', class: 'md-table-fig table-figure' }, ['table', { class: 'md-table' }, 0]],
    },
    table_head: { content: 'table_row', toDOM: () => ['thead', 0] },
    table_body: { content: 'table_row*', toDOM: () => ['tbody', 0] },
    table_row: {
      content: '(table_header | table_cell)+',
      attrs: { ...sid },
      toDOM: () => ['tr', { cid: cid(), mdtype: 'table_row', class: 'md-end-block' }, 0],
    },
    table_header: {
      content: 'text*',
      marks: '',
      whitespace: 'pre',
      attrs: { align: { default: null } },
      isolating: true,
      toDOM: (n): DOMOutputSpec => ['th', n.attrs.align ? { style: `text-align:${n.attrs.align}` } : {}, tdSpan()],
    },
    table_cell: {
      content: 'text*',
      marks: '',
      whitespace: 'pre',
      attrs: { align: { default: null } },
      isolating: true,
      toDOM: (n): DOMOutputSpec => ['td', n.attrs.align ? { style: `text-align:${n.attrs.align}` } : {}, tdSpan()],
    },
    meta_block: metaBlockSpec(),
    footnote_def: footnoteDefSpec(),
    toc: tocSpec(),
  },
  marks: {},
})
