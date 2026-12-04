// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest'
import { TextSelection } from 'prosemirror-state'
import { createEditor, cursorAt, type Editor } from '../src/editor/editor'
import { htmlToMarkdown, insertMarkdown, markdownToText, selectionMarkdown, stripControl } from '../src/renderer/clipboard/convert'

const K12_HTML =
  '<h2>Titel</h2><p>Ein <b>fetter</b> und <i>schiefer</i> <a href="https://example.org">Link</a>.</p><ul><li>eins</li><li>zwei</li></ul><table><tr><th>a</th><th>b</th></tr><tr><td>1</td><td>2</td></tr></table>'
const K12_EXPECTED = '## Titel\n\nEin **fetter** und *schiefer* [Link](https://example.org).\n\n- eins\n- zwei\n\n| a    | b    |\n| ---- | ---- |\n| 1    | 2    |'
const COPY_SOURCE = '# Kopf\n\nText mit **fett** und [Link](https://example.org).\n\n- eins\n- zwei\n'

let ed: Editor
beforeEach(() => {
  document.body.innerHTML = '<div id="write"></div>'
  ed = createEditor(document.getElementById('write')!, '')
})

describe('Smart Paste', () => {
  it('HTML with heading, list and table becomes Markdown, the h2 stays', () => {
    const m = htmlToMarkdown(K12_HTML)
    expect(m).toContain('## Titel')
    expect(m).toContain('- eins\n- zwei')
    expect(m).toMatch(/\| a \| b \|\n\| -+ \| -+ \|\n\| 1 \| 2 \|/)
  })

  it('pasted into an empty document gives the expected result, without a blank line after the final table', () => {
    ed.view.dispatch(insertMarkdown(ed.view.state, htmlToMarkdown(K12_HTML), ed.session))
    expect(ed.markdown()).toBe(K12_EXPECTED)
    expect(ed.view.dom.querySelector('h2')?.textContent).toContain('Titel')
  })

  it('Chromium\'s fragment wrapper and control characters are dropped', () => {
    expect(htmlToMarkdown('<html><body><!--StartFragment--><p>a\u0007b</p><!--EndFragment--></body></html>')).toBe('ab')
    expect(stripControl('a\u0000b\tc\nd')).toBe('ab\tc\nd')
  })

  it('a paragraph goes as text to the cursor', () => {
    ed.load('Vorher nachher')
    cursorAt(ed.view, 'Vorher', 6)
    ed.view.dispatch(insertMarkdown(ed.view.state, ' **mitten**'))
    expect(ed.markdown()).toBe('Vorher **mitten** nachher')
  })

  it('table at the end: no blank line after it; after a change inside it the rule for new blocks applies again', () => {
    ed.load('Text')
    ed.view.dispatch(ed.view.state.tr.setSelection(TextSelection.atEnd(ed.view.state.doc)))
    ed.view.dispatch(ed.view.state.tr.split(ed.view.state.selection.from))
    ed.view.dispatch(insertMarkdown(ed.view.state, '| a | b |\n| - | - |\n| 1 | 2 |', ed.session))
    const table = '| a    | b    |\n| ---- | ---- |\n| 1    | 2    |'
    expect(ed.markdown()).toBe('Text\n\n' + table)
    cursorAt(ed.view, '1', 1)
    ed.view.dispatch(ed.view.state.tr.insertText('0'))
    expect(ed.markdown()).toBe('Text\n\n' + table.replace('| 1    |', '| 10   |') + '\n\n')
  })
})

describe('Plain text into an empty document', () => {
  const SRC = '# Kopf\n\nText  mit *Stern*\n* eins\n* zwei\n\n\n'
  it('byte for byte, one undo step back to before the paste, redo brings it back', () => {
    ed.insertSource(SRC)
    expect(ed.markdown()).toBe(SRC)
    expect(ed.dirty()).toBe(true)
    expect(ed.run('undo')).toBe(true)
    expect(ed.markdown()).toBe('')
    expect(ed.dirty()).toBe(false)
    expect(ed.run('redo')).toBe(true)
    expect(ed.markdown()).toBe(SRC)
  })
})

describe('Copy', () => {
  it('select all: Markdown without the final line break', () => {
    ed.load(COPY_SOURCE)
    ed.view.dispatch(ed.view.state.tr.setSelection(TextSelection.create(ed.view.state.doc, 0, ed.view.state.doc.content.size)))
    expect(selectionMarkdown(ed.view.state, ed.session)).toBe(COPY_SOURCE.trimEnd())
  })

  it('selection inside a paragraph: its source', () => {
    ed.load(COPY_SOURCE)
    cursorAt(ed.view, 'mit', 0)
    const from = ed.view.state.selection.from
    ed.view.dispatch(ed.view.state.tr.setSelection(TextSelection.create(ed.view.state.doc, from, from + 'mit **fett**'.length)))
    expect(selectionMarkdown(ed.view.state, ed.session)).toBe('mit **fett**')
  })

  it('plain text without Markdown characters', () => {
    expect(markdownToText(COPY_SOURCE)).toBe('Kopf\n\nText mit fett und Link.\n\neins\nzwei')
  })
})
