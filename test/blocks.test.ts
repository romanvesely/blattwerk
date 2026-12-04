// @vitest-environment jsdom
// Special block types: YAML front matter, footnotes, TOC, alerts, HTML blocks, link
// reference definitions, table tools and block commands.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { TextSelection } from 'prosemirror-state'
import { createEditor, cursorAt, type Editor } from '../src/editor/editor'
import { parse } from '../src/editor/parse'

const corpus = (f: string) => readFileSync(join(__dirname, 'corpus', f), 'utf8')

function setup(src: string): { ed: Editor; write: HTMLElement } {
  document.body.innerHTML = '<content><div id="write"></div></content>'
  const write = document.getElementById('write')!
  return { ed: createEditor(write, src), write }
}

/** Text of all pieces with this class (decorations repeat their element per text piece). */
const text = (el: Element, sel: string) => [...el.querySelectorAll(sel)].map((e) => e.textContent).join('')

const types = (src: string) => {
  const out: string[] = []
  parse(src).doc.forEach((n) => out.push(n.type.name))
  return out
}

const key = (ed: Editor, k: string, mods: { ctrl?: boolean; shift?: boolean; alt?: boolean } = {}) => {
  const ev = new KeyboardEvent('keydown', { key: k, ctrlKey: !!mods.ctrl, shiftKey: !!mods.shift, altKey: !!mods.alt, bubbles: true, cancelable: true })
  return ed.view.someProp('handleKeyDown', (f) => f(ed.view, ev)) ?? false
}

const type = (ed: Editor, text: string) => {
  for (const ch of text) {
    const { from, to } = ed.view.state.selection
    const handled = ed.view.someProp('handleTextInput', (f) => f(ed.view, from, to, ch, () => ed.view.state.tr.insertText(ch, from, to)))
    if (!handled) ed.view.dispatch(ed.view.state.tr.insertText(ch, from, to))
  }
}

describe('parse', () => {
  it('YAML front matter, TOC and footnote definitions are their own blocks', () => {
    expect(types(corpus('09-yaml-toc-footnotes.md'))).toEqual([
      'meta_block', 'heading', 'toc', 'heading', 'paragraph', 'heading', 'paragraph', 'heading', 'paragraph',
      'footnote_def', 'footnote_def', 'footnote_def',
    ])
  })

  it('a footnote definition keeps its indented continuation lines', () => {
    const { doc } = parse(corpus('09-yaml-toc-footnotes.md'))
    const defs: string[] = []
    doc.forEach((n) => n.type.name === 'footnote_def' && defs.push(n.textContent))
    expect(defs[1]).toBe('[^lang]: Eine längere Fußnote\n    mit zweiter Zeile.\n\n    Und einem zweiten Absatz.')
  })

  it('front matter only at the start and only when closed', () => {
    expect(types('---\na: 1\n---\n\ntext')).toEqual(['meta_block', 'paragraph'])
    expect(types('---\na: 1\n...\n')).toEqual(['meta_block'])
    expect(types('text\n\n---\na: 1\n---\n')[0]).toBe('paragraph')
    expect(types('---\nnicht geschlossen\n')).not.toContain('meta_block')
    // fault tolerant: anything between the fences
    expect(types('---\n: [ kaputt\n---\n')).toEqual(['meta_block'])
  })

  it('[toc] only as a paragraph of its own at the top level', () => {
    expect(types('[TOC]\n')).toEqual(['toc'])
    expect(types('[toc] und mehr\n')).toEqual(['paragraph'])
    expect(types('> [toc]\n')).toEqual(['blockquote'])
  })
})

describe('save', () => {
  it('a changed front matter keeps its fences', () => {
    const { ed } = setup('---\ntitle: A\n...\n\n# X\n')
    cursorAt(ed.view, 'title: A', 8)
    type(ed, 'B')
    expect(ed.markdown()).toBe('---\ntitle: AB\n...\n\n# X\n')
  })

  it('a new TOC writes the line as typed', () => {
    const { ed } = setup('')
    type(ed, '[TOC]')
    key(ed, 'Enter')
    expect(ed.view.state.doc.firstChild!.type.name).toBe('toc')
    expect(ed.markdown()).toBe('[TOC]\n\n') // the empty paragraph after it
  })

  it('a typed footnote definition becomes a definition block, bytes unchanged', () => {
    const { ed } = setup('')
    type(ed, '[^a]: Text')
    expect(ed.view.state.doc.firstChild!.type.name).toBe('footnote_def')
    expect(ed.markdown()).toBe('[^a]: Text')
  })

  it('a typed link definition becomes a definition block, and links use it at once', () => {
    const { ed, write } = setup('Ein [Blatt][b] hier')
    ed.view.dispatch(ed.view.state.tr.setSelection(TextSelection.atEnd(ed.view.state.doc)))
    key(ed, 'Enter')
    type(ed, '[b]: https://example.org')
    expect(ed.view.state.doc.lastChild!.type.name).toBe('ref_def')
    expect(write.querySelector('p a')?.getAttribute('href')).toBe('https://example.org')
    expect(ed.markdown()).toBe('Ein [Blatt][b] hier\n\n[b]: https://example.org')
  })
})

describe('DOM', () => {
  it('meta block, TOC, footnote reference and definition structure', () => {
    const { write } = setup(corpus('09-yaml-toc-footnotes.md'))
    const meta = write.querySelector('pre.md-meta-block.md-end-block[mdtype=meta_block]')!
    expect(meta.textContent).toBe('title: Blütenkunde\ntags: [rosa, flieder]\ndatum: 2026-12-03')
    const toc = write.querySelector('div.md-toc.md-end-block[mdtype=toc][contenteditable=false]')!
    expect(toc.querySelector(':scope > div.md-toc-tooltip > button.btn.md-delete-toc')).not.toBeNull()
    const items = [...toc.querySelectorAll('p.md-toc-content[role=list] > span.md-toc-item[role=listitem] > a.md-toc-inner')]
    expect(items.map((a) => `${a.parentElement!.classList[1]} ${a.textContent}`)).toEqual([
      'md-toc-h1 YAML, Inhaltsverzeichnis, Fußnoten', 'md-toc-h2 Erster Abschnitt', 'md-toc-h3 Unterabschnitt', 'md-toc-h2 Zweiter Abschnitt',
    ])
    const sup = write.querySelector('sup.md-footnote[md-inline][data-ref="lang"]')!
    expect([...sup.children].map((c) => c.className.replace(' md-hidden', ''))).toEqual(['md-meta md-before', 'md-text', 'md-meta md-after'])
    expect(sup.querySelector('.md-text')!.textContent).toBe('lang')
    expect(sup.getAttribute('title')).toBe('Eine längere Fußnote\nmit zweiter Zeile.\n\nUnd einem zweiten Absatz.')
    const def = write.querySelector('div.footnotes.md-def-footnote.md-end-block[mdtype=def_footnote]')!
    expect(text(def, '.md-def-name')).toBe('[^1]')
    expect(def.querySelector('.md-def-split')!.textContent).toBe(': ')
    expect(text(def, '.md-def-content')).toBe('Erste Fußnote.')
    // [^1] is referenced twice
    expect(def.querySelectorAll('.md-reverse-footnote-area > a.reversefootnote[data-index]').length).toBe(2)
  })

  it('TOC follows the headings live and jumps on click', () => {
    const { ed, write } = setup('[toc]\n\n# Eins\n')
    cursorAt(ed.view, '# Eins', 6)
    type(ed, 'x')
    key(ed, 'Enter')
    type(ed, '## Zwei')
    expect([...write.querySelectorAll('.md-toc-item')].map((e) => e.textContent)).toEqual(['Einsx', 'Zwei'])
    write.querySelectorAll('.md-toc-item')[0].dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
    expect(ed.view.state.selection.$from.parent.textContent).toBe('# Einsx')
  })

  it('a missing footnote definition is pointed out', () => {
    const { write } = setup('Text[^fehlt] hier.\n')
    const sup = write.querySelector('sup.md-footnote')!
    expect(sup.classList.contains('md-footnote-missing')).toBe(true)
    expect(sup.getAttribute('title')).toContain('[^fehlt]')
  })

  it('no footnote in code, link text with address or escapes', () => {
    const { write } = setup('`[^a]` [^b](x) \\[^c] **[^d]**\n')
    expect([...write.querySelectorAll('sup.md-footnote')].map((s) => s.getAttribute('data-ref'))).toEqual(['d'])
  })

  it('alerts: div.md-alert with the title in the first paragraph', () => {
    const { write } = setup(corpus('10-extensions.md'))
    const alerts = [...write.querySelectorAll('div.md-alert[mdtype=blockquote]')]
    expect(alerts.map((a) => a.className)).toEqual([
      'md-alert md-alert-note', 'md-alert md-alert-tip', 'md-alert md-alert-important', 'md-alert md-alert-warning',
      'md-alert md-alert-caution', 'md-alert md-alert-note',
    ])
    const p = alerts[0].querySelector('p')!
    expect(p.querySelector('span.md-alert-text.md-alert-text-note > span.md-alert-text-container[data-text=note] > svg')).not.toBeNull()
    expect(p.querySelector('span.md-alert-text.md-alert-text-note[md-inline] > span.md-meta.md-after.md-content')!.textContent).toBe('[!NOTE]')
    // unknown kind stays a quote
    expect(write.querySelectorAll('blockquote[mdtype=blockquote]').length).toBe(1)
  })

  it('a quote turns into an alert while typing and back', () => {
    const { ed, write } = setup('> Text\n')
    cursorAt(ed.view, 'Text')
    type(ed, '[!TIP]\n')
    expect(write.querySelector('div.md-alert.md-alert-tip')).not.toBeNull()
    expect(ed.markdown()).toBe('> [!TIP]\n> Text\n')
    ed.run('alert:none')
    expect(write.querySelector('div.md-alert')).toBeNull()
    expect(ed.markdown()).toBe('> Text\n')
  })

  it('alert command on a paragraph wraps it', () => {
    const { ed } = setup('Achtung hier\n')
    cursorAt(ed.view, 'hier')
    expect(ed.run('alert:warning')).toBe(true)
    expect(ed.markdown()).toBe('> [!WARNING]\n> Achtung hier\n')
    ed.run('alert:caution')
    expect(ed.markdown()).toBe('> [!CAUTION]\n> Achtung hier\n')
  })

  it('HTML block: rendered without scripts, class, id and data-*; source with the cursor', () => {
    const src = '<div class="box" id="k" data-x="1" style="color: red" onclick="x()"><b>fett</b></div>\n\n<script>alert(1)</script>\n\ntext\n'
    const { ed, write } = setup(src)
    cursorAt(ed.view, 'text')
    const blocks = write.querySelectorAll('div.md-htmlblock.md-rawblock.md-end-block[mdtype=html_block]')
    expect(blocks.length).toBe(2)
    const shown = blocks[0].querySelector('div.md-htmlblock-container.md-rawblock-container')!
    const div = shown.querySelector('div')!
    expect(div.getAttribute('class')).toBeNull()
    expect(div.getAttribute('id')).toBeNull()
    expect(div.getAttribute('data-x')).toBeNull()
    expect(div.getAttribute('onclick')).toBeNull()
    expect(div.getAttribute('style')).toBe('color: red')
    expect(div.querySelector('b')!.textContent).toBe('fett')
    expect(blocks[1].querySelector('.md-htmlblock-container script')).toBeNull()
    expect(blocks[0].classList.contains('md-rawblock-on-edit')).toBe(false)
    cursorAt(ed.view, '<b>fett')
    expect(blocks[0].classList.contains('md-rawblock-on-edit')).toBe(true)
    expect(ed.markdown()).toBe(src)
  })

  it('HTML comment as a comment block', () => {
    const { write } = setup('<!--\nEin Kommentar\n-->\n\ntext\n')
    const block = write.querySelector('div.md-htmlblock')!
    expect(block.querySelector('.md-htmlblock-container > span.md-comment')!.textContent).toBe('<!--\nEin Kommentar\n-->')
  })

  it('link reference definition: name, separator, address as link', () => {
    const { write } = setup('[b]: https://example.org "Titel"\n')
    const def = write.querySelector('div.md-def-link.md-end-block[mdtype=def_link]')!
    expect(text(def, '.md-def-name')).toBe('[b]')
    expect(def.querySelector('a.md-def-url')!.getAttribute('href')).toBe('https://example.org')
    expect(text(def, '.md-def-title')).toBe(' "Titel"')
  })
})

describe('Enter', () => {
  it('<details> + Enter: HTML block with closing tag', () => {
    const { ed } = setup('')
    type(ed, '<details>')
    key(ed, 'Enter')
    type(ed, 'x')
    expect(ed.markdown()).toBe('<details>\n    x\n</details>\n\n')
  })

  it('an inline tag + Enter stays a paragraph', () => {
    const { ed } = setup('')
    type(ed, '<span>')
    key(ed, 'Enter')
    expect(ed.view.state.doc.firstChild!.type.name).toBe('paragraph')
  })

  it('--- + Enter below the first block is a rule, not front matter', () => {
    const { ed } = setup('a\n')
    ed.view.dispatch(ed.view.state.tr.setSelection(TextSelection.atEnd(ed.view.state.doc)))
    key(ed, 'Enter')
    type(ed, '---')
    key(ed, 'Enter')
    expect(ed.view.state.doc.child(1).type.name).toBe('horizontal_rule')
  })
})

/** Table at the start of the document; cursor into the cell containing `needle`. */
function table(src: string, needle: string) {
  const r = setup(src)
  cursorAt(r.ed.view, needle)
  return r
}

const T3 = '| a | b |\n|---|:-:|\n| 1 | 2 |\n| 3 | 4 |\n\nnach\n'

describe('table tools', () => {
  it('toolbar only while the cursor is in the table, with the align group of its column', () => {
    const { ed, write } = table(T3, '2')
    const bar = write.querySelector('figure > div.ty-table-edit.md-table-edit')!
    const gp = bar.querySelector('span.md-align-gp')!
    expect(gp.getAttribute('data-col')).toBe('1')
    expect(gp.querySelector('.md-align-center')!.classList.contains('active')).toBe(true)
    cursorAt(ed.view, 'nach')
    expect(write.querySelector('.ty-table-edit')).toBeNull()
  })

  it('Ctrl+Enter adds a row below, other rows stay as written', () => {
    const { ed } = table(T3, '1')
    key(ed, 'Enter', { ctrl: true })
    type(ed, 'x')
    expect(ed.markdown()).toBe('| a | b |\n|---|:-:|\n| 1 | 2 |\n| x |  |\n| 3 | 4 |\n\nnach\n')
  })

  it('Ctrl+Shift+Backspace deletes the row', () => {
    const { ed } = table(T3, '3')
    key(ed, 'Backspace', { ctrl: true, shift: true })
    expect(ed.markdown()).toBe('| a | b |\n|---|:-:|\n| 1 | 2 |\n\nnach\n')
  })

  it('Alt+Up moves the row, its line unchanged', () => {
    const { ed } = table(T3, '3')
    key(ed, 'ArrowUp', { alt: true })
    expect(ed.markdown()).toBe('| a | b |\n|---|:-:|\n| 3 | 4 |\n| 1 | 2 |\n\nnach\n')
  })

  it('alignment: only the delimiter row changes, its width kept', () => {
    const { ed, write } = table(T3, '1')
    ed.run('table:alignRight')
    expect(ed.markdown()).toBe('| a | b |\n|--:|:-:|\n| 1 | 2 |\n| 3 | 4 |\n\nnach\n')
    expect(write.querySelector('td')!.style.textAlign).toBe('right')
    ed.run('table:alignRight')
    expect(ed.markdown()).toBe(T3)
  })

  it('column insert rewrites the table padded', () => {
    const { ed } = table(T3, '1')
    ed.run('table:colRight')
    expect(ed.markdown()).toBe('| a    |      | b    |\n| ---- | ---- | :--: |\n| 1    |      | 2    |\n| 3    |      | 4    |\n\nnach\n')
  })

  it('column delete, move, table delete', () => {
    const { ed } = table(T3, '1')
    ed.run('table:colRightMove')
    expect(ed.markdown()).toBe('| b    | a    |\n| :--: | ---- |\n| 2    | 1    |\n| 4    | 3    |\n\nnach\n')
    ed.run('table:deleteCol')
    expect(ed.markdown()).toBe('| b    |\n| :--: |\n| 2    |\n| 4    |\n\nnach\n')
    ed.run('table:delete')
    expect(ed.markdown()).toBe('\n\nnach\n')
  })

  it('resize adds rows and columns', async () => {
    const { resizeTable } = await import('../src/editor/nodes/table')
    const { ed } = table(T3, '1')
    resizeTable(4, 2)(ed.view.state, ed.view.dispatch)
    expect(ed.markdown()).toBe('| a | b |\n|---|:-:|\n| 1 | 2 |\n| 3 | 4 |\n|  |  |\n\nnach\n')
    resizeTable(2, 1)(ed.view.state, ed.view.dispatch)
    expect(ed.markdown()).toBe('| a    |\n| ---- |\n| 1    |\n\nnach\n')
  })

  const T34 = '|      |      |      |\n| ---- | ---- | ---- |\n|      |      |      |\n|      |      |      |\n|      |      |      |\n\n'

  it('Ctrl+T dialog: Enter confirms 3 × 4', () => {
    const { ed } = setup('')
    key(ed, 't', { ctrl: true })
    expect(document.getElementById('table-insert-dialog')).not.toBeNull()
    expect(key(ed, 'Enter')).toBe(true)
    expect(document.getElementById('table-insert-dialog')).toBeNull()
    expect(ed.markdown()).toBe(T34)
  })

  it('Ctrl+T dialog: Enter in a field and the button confirm', () => {
    const { ed } = setup('')
    key(ed, 't', { ctrl: true })
    const input = document.getElementById('table-insert-cols')!
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
    expect(document.getElementById('table-insert-dialog')).toBeNull()
    expect(ed.markdown()).toBe(T34)
    const { ed: ed2 } = setup('')
    key(ed2, 't', { ctrl: true })
    document.querySelector<HTMLButtonElement>('#table-insert-dialog .btn-primary')!.click()
    expect(document.getElementById('table-insert-dialog')).toBeNull()
    expect(ed2.markdown()).toBe(T34)
  })

  it('context menu lists row and column actions', async () => {
    const { openMenu } = await import('../src/editor/nodes/table')
    const { ed } = table(T3, '1')
    openMenu(ed.view, 10, 10)
    const items = [...document.querySelectorAll('.md-table-context-menu li a')].map((a) => a.textContent)
    expect(items).toContain('Insert Column Left')
    expect(items).toContain('Move Row Down')
    document.querySelector<HTMLElement>('.md-table-context-menu li:nth-child(2)')!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
    expect(ed.markdown()).toBe('| a | b |\n|---|:-:|\n| 1 | 2 |\n|  |  |\n| 3 | 4 |\n\nnach\n')
  })

  it('table tools follow the UI language', async () => {
    const { openMenu } = await import('../src/editor/nodes/table')
    const { setLanguage } = await import('../src/i18n')
    setLanguage('de')
    try {
      const { ed } = table(T3, '1')
      openMenu(ed.view, 10, 10)
      const items = [...document.querySelectorAll('.md-table-context-menu li a')].map((a) => a.textContent)
      expect(items).toContain('Spalte links einfügen')
      expect(document.querySelector('.md-table-delete')?.getAttribute('title')).toBe('Tabelle löschen')
    } finally {
      setLanguage('en')
    }
  })
})

describe('block commands', () => {
  it('delete block, also the list item it leaves empty', () => {
    const { ed } = setup('a\n\n- b\n- c\n\nd\n')
    cursorAt(ed.view, 'b')
    ed.run('deleteBlock')
    expect(ed.markdown()).toBe('a\n\n- c\n\nd\n')
    cursorAt(ed.view, 'a')
    ed.run('deleteBlock')
    expect(ed.markdown()).toBe('- c\n\nd\n')
  })

  it('paragraph before and after a table', () => {
    const { ed } = table('| a |\n|---|\n| 1 |\n', '1')
    ed.run('paragraphAfter')
    type(ed, 'nach')
    cursorAt(ed.view, 'a')
    ed.run('paragraphBefore')
    type(ed, 'vor')
    expect(ed.markdown()).toBe('vor\n\n| a |\n|---|\n| 1 |\n\nnach\n')
  })

  it('select block selects the whole text', () => {
    const { ed } = setup('eins zwei\n')
    cursorAt(ed.view, 'zwei')
    ed.run('selectBlock')
    const { from, to } = ed.view.state.selection
    expect(ed.view.state.doc.textBetween(from, to)).toBe('eins zwei')
  })

  it('menu: front matter, TOC and HTML block', () => {
    const { ed } = setup('# A\n')
    ed.run('meta')
    type(ed, 'x: 1')
    expect(ed.markdown()).toBe('---\nx: 1\n---\n\n# A\n')
    cursorAt(ed.view, '# A')
    ed.run('toc')
    expect(ed.markdown()).toBe('---\nx: 1\n---\n\n[toc]\n\n# A\n')
  })
})
