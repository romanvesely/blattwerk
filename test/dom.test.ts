// @vitest-environment jsdom
// Expected block structure of #write.
import { describe, it, expect } from 'vitest'
import { createEditor, cursorAt, type Editor } from '../src/editor/editor'

function setup(src: string): { ed: Editor; write: HTMLElement } {
  document.body.innerHTML = '<content><div id="write"></div></content>'
  const write = document.getElementById('write')!
  return { ed: createEditor(write, src), write }
}

/** Tag, classes and chosen attributes, one line per element, indented by depth (no text, no cid values). */
function sketch(root: Element, attrs = ['mdtype', 'data-mark', 'start', 'type', 'checked']): string[] {
  const out: string[] = []
  const walk = (el: Element, depth: number) => {
    for (const c of el.children) {
      if (c.matches('span:not(.td-span), strong, em, del, code, a, br, img')) continue
      const cls = [...c.classList].filter((k) => !k.startsWith('ProseMirror') && !k.startsWith('md-focus')).map((k) => '.' + k).join('')
      const at = attrs.filter((a) => c.hasAttribute(a)).map((a) => `[${a}=${c.getAttribute(a)}]`).join('')
      out.push('  '.repeat(depth) + c.tagName.toLowerCase() + cls + at)
      walk(c, depth + 1)
    }
  }
  walk(root, 0)
  return out
}

describe('lists', () => {
  it('ul/ol with marker and start, li with mdtype, text always in p', () => {
    const { write } = setup('- a\n  * b\n\n3. c\n1) d\n')
    expect(sketch(write)).toEqual([
      'ul.ul-list[mdtype=list][data-mark=-]',
      '  li.md-list-item[mdtype=list_item]',
      '    p.md-end-block.md-p[mdtype=paragraph]',
      '    ul.ul-list[mdtype=list][data-mark=*]',
      '      li.md-list-item[mdtype=list_item]',
      '        p.md-end-block.md-p[mdtype=paragraph]',
      'ol.ol-list[mdtype=list][start=3]',
      '  li.md-list-item[mdtype=list_item]',
      '    p.md-end-block.md-p[mdtype=paragraph]',
      'ol.ol-list[mdtype=list][start=]',
      '  li.md-list-item[mdtype=list_item]',
      '    p.md-end-block.md-p[mdtype=paragraph]',
    ])
    for (const e of write.querySelectorAll('ul, ol, li')) expect(e.getAttribute('cid')).toMatch(/^n\d+$/)
  })

  it('task items: classes on the li, a real checkbox as first child, the marker hidden', () => {
    const { write } = setup('- [ ] offen\n- [x] erledigt\n- normal\n')
    expect(sketch(write)).toEqual([
      'ul.ul-list[mdtype=list][data-mark=-]',
      '  li.md-list-item.task-list-item.md-task-list-item.task-list-not-done[mdtype=list_item]',
      '    input[type=checkbox]',
      '    p.md-end-block.md-p[mdtype=paragraph]',
      '  li.md-list-item.task-list-item.md-task-list-item.task-list-done[mdtype=list_item]',
      '    input[type=checkbox][checked=]',
      '    p.md-end-block.md-p[mdtype=paragraph]',
      '  li.md-list-item[mdtype=list_item]',
      '    p.md-end-block.md-p[mdtype=paragraph]',
    ])
    const marker = write.querySelector('li p .md-task-marker')!
    expect(marker.textContent).toBe('[ ] ')
    expect(marker.classList.contains('md-meta')).toBe(true)
  })

  it('clicking the checkbox toggles the task in the text', () => {
    const { ed, write } = setup('- [ ] offen\n- [x] erledigt\n')
    ;(write.querySelector('input') as HTMLInputElement).click()
    expect(ed.markdown()).toBe('- [x] offen\n- [x] erledigt\n')
    expect(write.querySelector('li')!.classList.contains('task-list-done')).toBe(true)
    ;(write.querySelectorAll('input')[1] as HTMLInputElement).click()
    expect(ed.markdown()).toBe('- [x] offen\n- [ ] erledigt\n')
  })

  it('only the list item is the focus container', () => {
    const { ed, write } = setup('- a\n  - b\n')
    cursorAt(ed.view, 'b', 1)
    expect([...write.querySelectorAll('.md-focus-container')].map((e) => e.tagName)).toEqual(['LI'])
    expect(write.querySelector('.md-focus')!.tagName).toBe('P')
  })
})

describe('rule and table', () => {
  it('hr sits in div.md-hr', () => {
    const { write } = setup('a\n\n---\n')
    expect(sketch(write, ['mdtype', 'tabindex', 'contenteditable'])).toEqual([
      'p.md-end-block.md-p[mdtype=paragraph]',
      'div.md-hr.md-end-block[mdtype=hr][tabindex=-1][contenteditable=false]',
      '  hr',
    ])
  })

  it('table in figure, cell content in span.td-span', () => {
    const { write } = setup('| a | b |\n| - | - |\n| 1 | 2 |\n')
    expect(sketch(write)).toEqual([
      'figure.md-table-fig.table-figure[mdtype=table]',
      // the cursor starts in the first cell, so the toolbar is there
      '  div.ty-table-edit.md-table-edit.md-tooltip-remove',
      '  table.md-table',
      '    thead',
      '      tr.md-end-block[mdtype=table_row]',
      '        th',
      '          span.td-span[mdtype=table_cell]',
      '        th',
      '          span.td-span[mdtype=table_cell]',
      '    tbody',
      '      tr.md-end-block[mdtype=table_row]',
      '        td',
      '          span.td-span[mdtype=table_cell]',
      '        td',
      '          span.td-span[mdtype=table_cell]',
    ])
    expect(write.querySelector('figure')!.getAttribute('cid')).toMatch(/^n\d+$/)
    expect(write.querySelector('tr')!.getAttribute('cid')).toMatch(/^n\d+$/)
  })

  it('cursor in a cell: span.td-span is the focus block, the row the focus container', () => {
    const { ed, write } = setup('| a | b |\n| - | - |\n| 1 | 2 |\n')
    cursorAt(ed.view, '2', 0)
    expect([...write.querySelectorAll('.md-focus')].map((e) => e.tagName + '.' + e.classList[0])).toEqual(['SPAN.td-span'])
    expect([...write.querySelectorAll('.md-focus-container')].map((e) => e.tagName)).toEqual(['TR'])
    expect(write.querySelector('td.md-focus, th.md-focus')).toBeNull()
  })
})
