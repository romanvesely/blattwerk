import { describe, it, expect } from 'vitest'
import { EditorState, TextSelection, type Transaction } from 'prosemirror-state'
import type { Node } from 'prosemirror-model'
import { parse } from '../src/editor/parse'
import { serialize } from '../src/editor/serialize'
import { schema } from '../src/editor/schema'

/** Position right after `needle` inside the first textblock that contains it. */
function posAfter(doc: Node, needle: string): number {
  let at = -1
  doc.descendants((n, pos) => {
    if (at >= 0) return false
    if (n.isTextblock) {
      const k = n.textContent.indexOf(needle)
      if (k >= 0) at = pos + 1 + k + needle.length
      return false
    }
    return true
  })
  if (at < 0) throw new Error('not found: ' + needle)
  return at
}

function edit(src: string, fn: (s: EditorState) => Transaction): string {
  const { doc, session } = parse(src)
  let state = EditorState.create({ doc })
  state = state.apply(fn(state))
  return serialize(state.doc, session)
}
const insert = (needle: string, text: string) => (s: EditorState) => s.tr.insertText(text, posAfter(s.doc, needle))

/** Find the n-th node of a type, return [node, pos]. */
function nth(doc: Node, type: string, n = 0): [Node, number] {
  const found: [Node, number][] = []
  doc.descendants((node, pos) => {
    if (node.type.name === type) found.push([node, pos])
    return true
  })
  return found[n]
}

describe('list items', () => {
  const src = '- eins\n-   zwei mit breitem Abstand\n  Fortsetzung\n* andere Liste\n\n1) a\n1) b\n\n10. x\n   - tief\n\n     lose\n11. y\n'
  it('editing one item rewrites only that item', () => {
    const out = edit(src, insert('zwei', '!'))
    expect(out).toBe(src.replace('zwei mit', 'zwei! mit'))
  })
  it('a lazy continuation stays in unchanged siblings', () => {
    const s = '- a\nlazy\n- b\n'
    expect(edit(s, insert('b', 'X'))).toBe('- a\nlazy\n- bX\n')
  })
  it('nested items keep their indentation, only the edited one changes', () => {
    const out = edit(src, insert('tief', '!'))
    expect(out).toBe(src.replace('tief', 'tief!'))
    const out2 = edit(src, insert('lose', '!'))
    expect(out2).toBe(src.replace('lose', 'lose!'))
  })
  it('a new item copies the marker of its sibling and continues numbering', () => {
    // split after "a" in "1) a" -> new item
    const out = edit(src, (s) => {
      const [item, pos] = nth(s.doc, 'list_item', 3) // "1) a"
      const end = pos + item.nodeSize
      const p = schema.nodes.paragraph.create(null, schema.text('neu'))
      return s.tr.insert(end, schema.nodes.list_item.create(null, p))
    })
    expect(out).toBe(src.replace('1) a\n', '1) a\n2) neu\n'))
  })
  it('a new bullet item uses the sibling marker and spacing', () => {
    const out = edit(src, (s) => {
      const [item, pos] = nth(s.doc, 'list_item', 1) // "-   zwei"
      const p = schema.nodes.paragraph.create(null, schema.text('drei'))
      return s.tr.insert(pos + item.nodeSize, schema.nodes.list_item.create(null, p))
    })
    expect(out).toBe(src.replace('  Fortsetzung\n', '  Fortsetzung\n-   drei\n'))
  })
  it('deleting an item leaves the others untouched', () => {
    const out = edit(src, (s) => {
      const [item, pos] = nth(s.doc, 'list_item', 0)
      return s.tr.delete(pos, pos + item.nodeSize)
    })
    expect(out).toBe(src.replace('- eins\n', ''))
  })
  it('a new item in a loose list gets a blank line', () => {
    const s = '- a\n\n- b\n'
    const out = edit(s, (st) => {
      const [item, pos] = nth(st.doc, 'list_item', 1)
      const p = schema.nodes.paragraph.create(null, schema.text('c'))
      return st.tr.insert(pos + item.nodeSize, schema.nodes.list_item.create(null, p))
    })
    expect(out).toBe('- a\n\n- b\n\n- c\n')
  })
  it('tab-indented nested items keep the tab', () => {
    const s = '- b\n\t- mit Tab\n\t\t- zwei Tabs\n'
    expect(edit(s, insert('zwei Tabs', '!'))).toBe(s.replace('zwei Tabs', 'zwei Tabs!'))
    expect(edit(s, insert('mit Tab', '!'))).toBe(s.replace('mit Tab', 'mit Tab!'))
  })
})

describe('blockquote children', () => {
  const src = '> erster Absatz\n> noch eine Zeile\n>\n>zweiter ohne Leerzeichen\n>\n> > innen\n> > innen 2\n'
  it('editing one child leaves the others and their prefixes alone', () => {
    expect(edit(src, insert('zweiter', '!'))).toBe(src.replace('zweiter', 'zweiter!'))
    expect(edit(src, insert('innen 2', '!'))).toBe(src.replace('innen 2', 'innen 2!'))
  })
  it('a new paragraph uses the quote prefix of the file', () => {
    const out = edit(src, (s) => {
      const [, pos] = nth(s.doc, 'paragraph', 0)
      return s.tr.insert(pos, schema.nodes.paragraph.create(null, schema.text('neu')))
    })
    expect(out).toBe('> neu\n>\n' + src)
  })
  it('lazy continuation in a sibling survives', () => {
    const s = '> a\nfaul\n>\n> b\n'
    expect(edit(s, insert('b', '!'))).toBe('> a\nfaul\n>\n> b!\n')
  })
})

describe('table cells', () => {
  const src = '| Spalte A | Spalte B |\n|:---------|---------:|\n| a1       | `b1`     |\n| a2 | **b2** |\n'
  it('editing a cell keeps the other cells and the column width', () => {
    expect(edit(src, insert('a1', 'x'))).toBe(src.replace('| a1       |', '| a1x      |'))
  })
  it('other rows stay byte-identical', () => {
    const out = edit(src, insert('a2', 'yy'))
    expect(out).toBe(src.replace('| a2 |', '| a2yy |'))
  })
  it('a pipe typed into a cell is escaped', () => {
    expect(edit(src, insert('a2', '|'))).toBe(src.replace('| a2 |', '| a2\\| |'))
  })
  it('a new row follows the header style', () => {
    const out = edit(src, (s) => {
      const [body, pos] = nth(s.doc, 'table_body')
      const cells = [schema.nodes.table_cell.create(null, schema.text('c')), schema.nodes.table_cell.create(null, schema.text('d'))]
      return s.tr.insert(pos + body.nodeSize - 1, schema.nodes.table_row.create(null, cells))
    })
    expect(out).toBe(src + '| c | d |\n')
  })
})

describe('file style', () => {
  it('CRLF files stay CRLF when edited', () => {
    const src = '# T\r\n\r\nAbsatz\r\n\r\n- a\r\n- b\r\n'
    expect(edit(src, insert('Absatz', ' neu'))).toBe(src.replace('Absatz', 'Absatz neu'))
    const out = edit(src, (s) => s.tr.insert(s.doc.content.size, schema.nodes.paragraph.create(null, schema.text('Ende'))))
    expect(out).toBe(src + '\r\nEnde\r\n')
  })
  it('new code blocks use the fence of the file', () => {
    const src = '~~~\nx\n~~~\n'
    const out = edit(src, (s) =>
      s.tr.insert(s.doc.content.size, schema.nodes.code_block.create({ info: 'js', fence: parse(src).session.style.fence }, schema.text('y'))),
    )
    expect(out).toBe(src + '\n~~~js\ny\n~~~\n')
  })
  it('a code block keeps its fence lines when the code changes', () => {
    const src = '````  js  \nalt\n`````\n'
    expect(edit(src, insert('alt', 'neu'))).toBe('````  js  \naltneu\n`````\n')
  })
  it('a file without final newline keeps it that way', () => {
    const src = 'a\n\nb'
    expect(edit(src, insert('b', 'c'))).toBe('a\n\nbc')
    expect(edit(src, insert('a', 'x'))).toBe('ax\n\nb')
  })
  it('splitting a paragraph inserts a blank line between the halves', () => {
    const src = 'eins zwei\n\nrest\n'
    const out = edit(src, (s) => s.tr.split(posAfter(s.doc, 'eins')))
    expect(out).toBe('eins\n\n zwei\n\nrest\n')
  })
  it('inserting a paragraph before the first one keeps them apart', () => {
    const src = 'a\n'
    const out = edit(src, (s) => s.tr.insert(0, schema.nodes.paragraph.create(null, schema.text('neu'))))
    expect(out).toBe('neu\n\na\n')
  })
  it('heading level change keeps the rest', () => {
    const src = '# T\n\ntext\n'
    const out = edit(src, (s) => {
      const tr = s.tr.setSelection(TextSelection.create(s.doc, 1))
      return tr.insertText('#', 1)
    })
    expect(out).toBe('## T\n\ntext\n')
  })
})
