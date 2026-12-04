// @vitest-environment jsdom
// Plays every case test/cases/<ID>.md in the editor (keys in, saved markdown out) and compares
// the saved markdown with the expected bytes. The case files are only read.
import { describe, it, expect } from 'vitest'
import { TextSelection, Selection } from 'prosemirror-state'
import { createEditor, type Editor } from '../src/editor/editor'
import { allCases, tokenize, KEYS, TODO, type Case } from './behavior-cases'

class Driver {
  mods = new Set<string>()
  constructor(readonly ed: Editor) {}
  get view() {
    return this.ed.view
  }

  /** A field outside the document text has the focus (language field of a code block). */
  get field(): HTMLElement | null {
    const el = document.activeElement as HTMLElement | null
    return el && el !== this.view.dom && el.isContentEditable !== false && el.hasAttribute('contenteditable') ? el : null
  }

  typeChar(ch: string) {
    const field = this.field
    if (field) {
      field.textContent += ch
      field.dispatchEvent(new InputEvent('input', { bubbles: true, data: ch }))
      return
    }
    const { from, to } = this.view.state.selection
    const handled = this.view.someProp('handleTextInput', (f) => f(this.view, from, to, ch, () => this.view.state.tr.insertText(ch, from, to)))
    if (!handled) this.view.dispatch(this.view.state.tr.insertText(ch, from, to))
  }

  press(key: string) {
    const ctrl = this.mods.has('ctrl')
    const alt = this.mods.has('alt')
    const shift = this.mods.has('shift')
    if (!ctrl && !alt && key.length === 1) return this.typeChar(key)
    const ev = new KeyboardEvent('keydown', { key, ctrlKey: ctrl, altKey: alt, shiftKey: shift, bubbles: true, cancelable: true })
    const field = this.field
    if (field) {
      field.dispatchEvent(ev)
      return
    }
    if (this.view.someProp('handleKeyDown', (f) => f(this.view, ev))) return
    this.fallback(key, shift)
  }

  /** What the browser would do for keys no handler took: move the cursor. */
  fallback(key: string, shift: boolean) {
    const { state } = this.view
    const sel = state.selection
    const head = sel.head
    const $head = state.doc.resolve(head)
    let target: number | null = null
    if (key === 'ArrowLeft') target = Selection.findFrom(state.doc.resolve(head - 1), -1, true)?.head ?? null
    if (key === 'ArrowLeft' && $head.parentOffset > 0) target = head - 1
    if (key === 'ArrowRight') target = $head.parentOffset < $head.parent.content.size ? head + 1 : (Selection.findFrom(state.doc.resolve($head.after()), 1, true)?.head ?? null)
    if (key === 'Home' || key === 'End') {
      const text = $head.parent.textContent
      const off = $head.parentOffset
      const a = text.lastIndexOf('\n', off - 1) + 1
      const nl = text.indexOf('\n', off)
      target = $head.start() + (key === 'Home' ? a : nl < 0 ? text.length : nl)
    }
    if (key === 'ArrowDown') target = Selection.findFrom(state.doc.resolve($head.after()), 1, true)?.head ?? null
    if (key === 'ArrowUp') target = Selection.findFrom(state.doc.resolve($head.before()), -1, true)?.head ?? null
    if (target === null) return
    const anchor = shift ? sel.anchor : target
    this.view.dispatch(state.tr.setSelection(TextSelection.create(state.doc, anchor, target)))
  }

  run(line: string) {
    for (const step of tokenize(line)) {
      if ('wait' in step) continue
      if ('down' in step) this.mods.add(step.down)
      else if ('up' in step) this.mods.delete(step.up)
      else if ('key' in step) this.press(KEYS[step.key] ?? step.key)
      else for (const ch of step.text) this.press(ch)
    }
  }
}

function play(c: Case): string {
  document.body.innerHTML = '<content><div id="write"></div></content>'
  const ed = createEditor(document.getElementById('write')!, '')
  const d = new Driver(ed)
  for (const line of c.input) d.run(line)
  return ed.markdown()
}

const show = (s: string) => JSON.stringify(s)
const cases = allCases()

describe('Behavior cases', () => {
  for (const c of cases) {
    const todo = TODO[c.id]
    if (todo) {
      it.todo(`${c.id} ${c.title} (${todo})`)
      continue
    }
    it(`${c.id} ${c.title}`, () => {
      expect(show(play(c))).toBe(show(c.expected))
    })
  }
})
