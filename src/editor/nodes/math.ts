// Math blocks `$$ … $$` and math fences (```math) rendered with MathJax 4 (SVG).
//
// Block: `div.mathjax-block.md-end-block.md-math-block.md-rawblock` with a control
// bar and `div.md-rawblock-container.md-math-container > mjx-container`. With the cursor inside
// it gets `.md-rawblock-on-edit` and the panel `div.md-mathblock-panel.md-rawblock-panel`
// (tag fields before/after, a CodeMirror for the TeX source, live preview in `.code-tooltip`).
// Leaving: Ctrl+Enter, arrow keys at the edge, a click elsewhere.
//
// All display formulas of the document render together in document order, so macros from
// `\def`/`\newcommand` and equation numbers carry over (`math` pass below).

import CodeMirror from 'codemirror'
import 'codemirror/mode/stex/stex.js'
import { TextSelection, type Command } from 'prosemirror-state'
import type { Node } from 'prosemirror-model'
import type { Decoration, EditorView, NodeView } from 'prosemirror-view'
import { undo, redo } from 'prosemirror-history'
import { schema } from '../schema'
import { texToSvg, type TexResult } from '../render/mathjax'
import { registerPreview, type FencePanel, type FencePreview } from './advanced'
import { diff, exitBlock, placeBlock } from './code'
import { mathOptions, prefs } from './options'
import { t } from '../../i18n'
import { cmMod } from '../../platform'

const T = schema.nodes

// ---------------------------------------------------------------------------------------------
// the document-wide pass

interface MathSource {
  el: HTMLElement
  tex(): string
  apply(r: TexResult): void
}

const sources = new Set<MathSource>()
let timer: ReturnType<typeof setTimeout> | null = null
let lastKey = ''
let lastResults: TexResult[] = []
let mathCounter = 0

function order(a: MathSource, b: MathSource) {
  return a.el.compareDocumentPosition(b.el) & 4 /* following */ ? -1 : 1
}

/** Renders all formulas again after a short pause (typing) or at once (`now`). */
export function scheduleMath(now = false) {
  if (timer) clearTimeout(timer)
  timer = setTimeout(runMath, now ? 0 : 120)
}

async function runMath() {
  timer = null
  const list = [...sources].filter((s) => s.el.isConnected).sort(order)
  const items = list.map((s) => ({ tex: s.tex(), display: true }))
  // numbering and packages change the output of the same TeX
  const key = JSON.stringify([mathOptions.numbering, mathOptions.physics, items.map((i) => i.tex)])
  const results = key === lastKey ? lastResults : await texToSvg(items)
  lastKey = key
  lastResults = results
  list.forEach((s, i) => s.apply(results[i]))
  document.dispatchEvent(new CustomEvent('blattwerk:math-rendered'))
}

/** Renders every formula anew (menu command that re-renders all math). */
export function rerenderMath() {
  lastKey = ''
  scheduleMath(true)
}

function show(target: HTMLElement, r: TexResult | undefined, errorBox?: HTMLElement) {
  if (!r) return
  if ('html' in r) {
    target.innerHTML = r.html
    if (errorBox) errorBox.replaceChildren()
  } else if (errorBox) errorBox.textContent = r.error
  else {
    target.replaceChildren()
    const err = document.createElement('span')
    err.className = 'md-math-error'
    err.textContent = r.error
    target.appendChild(err)
  }
}

// ---------------------------------------------------------------------------------------------
// commands

/** Enter in a paragraph that is just `$$`: a math block, cursor inside. */
export const enterMath: Command = (state, dispatch) => {
  const { $from, empty } = state.selection
  if (!empty || $from.parent.type !== T.paragraph || $from.parentOffset !== $from.parent.content.size) return false
  if ($from.parent.textContent.trim() !== '$$') return false
  if (dispatch) dispatch(placeBlock(state, T.math_block.create(), true))
  return true
}

/** Ctrl+Shift+M: a math block in place of an empty paragraph, else after the block with the cursor. */
export const insertMathBlock: Command = (state, dispatch) => {
  const { $from } = state.selection
  if (!$from.parent.isTextblock || $from.parent.type.spec.code) return false
  if (dispatch) {
    const empty = $from.parent.type === T.paragraph && $from.parent.content.size === 0
    dispatch(placeBlock(state, T.math_block.create(), empty))
  }
  return true
}

/** Ctrl+Enter in a math block: done, cursor below it. */
export const finishMath: Command = (state, _dispatch, view) => {
  const { $from } = state.selection
  if ($from.parent.type !== T.math_block || !view) return false
  return exitBlock(view, $from.before(), 1)
}

// ---------------------------------------------------------------------------------------------
// block view

const div = (cls: string, editable?: string) => {
  const d = document.createElement('div')
  d.className = cls
  if (editable !== undefined) d.setAttribute('contenteditable', editable)
  return d
}

function tagField(side: 'before' | 'after') {
  const box = div(`md-rawblock-control md-rawblock-${side}`, 'false')
  const input = document.createElement('span')
  input.className = `md-math-tag-input ty-input ty-input-${side}`
  input.tabIndex = -1
  input.setAttribute('contenteditable', 'plaintext-only')
  box.appendChild(input)
  return box
}

export class MathBlockView implements NodeView, MathSource {
  dom: HTMLElement
  el: HTMLElement
  node: Node
  container: HTMLElement
  panel: HTMLElement | null = null
  preview: HTMLElement | null = null
  errorBox: HTMLElement
  cm: CodeMirror.Editor | null = null
  updating = false
  editing = false
  destroyed = false
  result: TexResult | undefined

  constructor(
    node: Node,
    readonly view: EditorView,
    readonly getPos: () => number | undefined,
    decorations: readonly Decoration[],
  ) {
    this.node = node
    const d = (this.dom = this.el = div('mathjax-block md-end-block md-math-block md-rawblock', 'false'))
    d.id = 'mathjax-n' + ++mathCounter
    d.setAttribute('spellcheck', 'false')
    d.setAttribute('mdtype', 'math_block')
    d.setAttribute('data-math-tag-before', '0')
    d.setAttribute('data-math-tag-after', '0')
    d.setAttribute('data-math-labels', '[]')
    const bar = div('md-rawblock-tooltip md-rawblock-control', 'false')
    const name = document.createElement('span')
    name.className = 'md-rawblock-tooltip-name'
    name.textContent = 'math'
    const btn = (cls: string, hint: string, label: string, fn: () => void) => {
      const b = document.createElement('span')
      b.className = `md-rawblock-tooltip-btn ${cls}`
      b.setAttribute('ty-hint', hint)
      b.textContent = label
      b.addEventListener('mousedown', (e) => {
        e.preventDefault()
        fn()
      })
      return b
    }
    bar.append(
      name,
      btn('md-rawblock-tooltip-edit-btn', t('renderer.math.source'), '</>', () => this.enter(false)),
      btn('md-rawblock-tooltip-ok-btn', t('renderer.math.done'), '✓', () => this.exit(1)),
    )
    this.container = div('md-rawblock-container md-math-container')
    this.container.tabIndex = -1
    this.errorBox = div('md-rawblock-error md-diagram-panel-error')
    d.append(bar, this.container, this.errorBox)
    d.addEventListener('mousedown', (e) => {
      if (this.editing || (e.target as Element).closest('.md-rawblock-tooltip')) return
      e.preventDefault()
      this.enter(true)
    })
    sources.add(this)
    this.setEditing(decorations.some(isFocus))
    if (!this.node.textContent.trim()) this.showEmpty()
    scheduleMath(true)
  }

  tex() {
    return this.node.textContent
  }

  apply(r: TexResult) {
    this.result = r
    if (!this.node.textContent.trim()) return this.showEmpty()
    show(this.container, r, this.errorBox)
    if (this.preview) show(this.preview, r)
  }

  showEmpty() {
    this.container.replaceChildren()
    this.errorBox.replaceChildren()
    const hint = document.createElement('span')
    hint.className = 'md-math-empty'
    hint.textContent = t('renderer.math.placeholder')
    this.container.appendChild(hint)
    this.preview?.replaceChildren()
  }

  /** Cursor into the block: at the end of the source (or, from a click, also the end). */
  enter(_click: boolean) {
    const pos = this.getPos()
    if (pos === undefined) return
    const end = pos + 1 + this.node.content.size
    this.view.dispatch(this.view.state.tr.setSelection(TextSelection.create(this.view.state.doc, end)))
    this.setSelection(this.node.content.size, this.node.content.size)
  }

  exit(dir: -1 | 1) {
    const pos = this.getPos()
    if (pos !== undefined) exitBlock(this.view, pos, dir)
  }

  setEditing(on: boolean) {
    if (on === this.editing) return
    this.editing = on
    this.dom.classList.toggle('md-rawblock-on-edit', on)
    if (on) {
      const panel = (this.panel = div('md-mathblock-panel md-rawblock-panel', 'false'))
      const input = div('md-rawblock-control md-rawblock-input md-mathblock-input')
      const tip = div('code-tooltip', 'false')
      this.preview = div('md-mathjax-preview', 'false')
      tip.appendChild(this.preview)
      panel.append(tagField('before'), input, tagField('after'), tip)
      this.container.remove()
      this.dom.insertBefore(panel, this.errorBox)
      this.cm = CodeMirror(input, {
        value: this.node.textContent,
        theme: 'inner',
        mode: 'stex',
        lineWrapping: true,
        viewportMargin: Infinity,
        scrollbarStyle: 'null',
        placeholder: t('renderer.math.placeholder'),
        extraKeys: this.cmKeys(),
      } as CodeMirror.EditorConfiguration)
      this.cm.getWrapperElement().classList.add('cm-s-null-scroll')
      const cm = this.cm
      if (!this.dom.isConnected) queueMicrotask(() => !this.destroyed && cm.refresh())
      this.cm.on('changes', () => {
        if (!this.updating) this.valueChanged()
        if (this.cm?.hasFocus()) this.forwardSelection()
      })
      this.cm.on('cursorActivity', () => {
        if (!this.updating && this.cm?.hasFocus()) this.forwardSelection()
      })
      this.cm.on('focus', () => this.forwardSelection())
      if (this.result && this.node.textContent.trim()) show(this.preview, this.result)
    } else {
      this.panel?.remove()
      this.panel = this.preview = null
      this.cm = null
      this.dom.insertBefore(this.container, this.errorBox)
    }
  }

  cmKeys(): CodeMirror.KeyMap {
    const edge = (dir: -1 | 1) => (cm: CodeMirror.Editor) => {
      if (cm.somethingSelected()) return CodeMirror.Pass
      const moved = cm.findPosV(cm.getCursor(), dir, 'line') as CodeMirror.Position & { hitSide?: boolean }
      if (!moved.hitSide) return CodeMirror.Pass
      this.exit(dir)
    }
    const side = (dir: -1 | 1) => (cm: CodeMirror.Editor) => {
      if (cm.somethingSelected()) return CodeMirror.Pass
      const at = cm.indexFromPos(cm.getCursor())
      if (dir < 0 ? at !== 0 : at !== cm.getValue().length) return CodeMirror.Pass
      this.exit(dir)
    }
    const run = (cmd: Command) => () => {
      cmd(this.view.state, this.view.dispatch)
    }
    const mod = cmMod()
    return {
      Up: edge(-1),
      Down: edge(1),
      Left: side(-1),
      Right: side(1),
      [`${mod}-Enter`]: () => this.exit(1),
      Esc: () => this.exit(1),
      [`${mod}-Z`]: run(undo),
      [`Shift-${mod}-Z`]: run(redo),
      [`${mod}-Y`]: run(redo),
    }
  }

  forwardSelection() {
    // CodeMirror reports the cursor before the change: the text goes first
    if (!this.updating) this.valueChanged()
    const cm = this.cm
    const pos = this.getPos()
    if (!cm || pos === undefined || this.destroyed) return
    const state = this.view.state
    const anchor = cm.indexFromPos(cm.getCursor('anchor')) + pos + 1
    const head = cm.indexFromPos(cm.getCursor('head')) + pos + 1
    const sel = TextSelection.create(state.doc, anchor, head)
    if (!sel.eq(state.selection)) this.view.dispatch(state.tr.setSelection(sel))
  }

  valueChanged() {
    const pos = this.getPos()
    if (!this.cm || pos === undefined) return
    const change = diff(this.node.textContent, this.cm.getValue())
    if (!change) return
    const start = pos + 1
    this.view.dispatch(this.view.state.tr.replaceWith(start + change.from, start + change.to, change.text ? schema.text(change.text) : []))
  }

  setSelection(anchor: number, head: number) {
    this.setEditing(true)
    const cm = this.cm!
    this.updating = true
    cm.focus()
    cm.setSelection(cm.posFromIndex(anchor), cm.posFromIndex(head))
    this.updating = false
  }

  update(node: Node, decorations: readonly Decoration[]): boolean {
    if (node.type !== this.node.type) return false
    const changed = node.textContent !== this.node.textContent
    this.node = node
    this.setEditing(decorations.some(isFocus))
    if (this.cm) {
      const change = diff(this.cm.getValue(), node.textContent)
      if (change) {
        this.updating = true
        this.cm.replaceRange(change.text, this.cm.posFromIndex(change.from), this.cm.posFromIndex(change.to))
        this.updating = false
      }
    }
    if (changed) {
      if (!node.textContent.trim()) this.showEmpty()
      scheduleMath()
    }
    return true
  }

  selectNode() {
    this.enter(true)
  }

  stopEvent() {
    return true
  }

  ignoreMutation() {
    return true
  }

  destroy() {
    this.destroyed = true
    sources.delete(this)
  }
}

const isFocus = (d: Decoration) => !!(d as unknown as { spec: { focus?: boolean } }).spec.focus

export const mathView = (node: Node, view: EditorView, getPos: () => number | undefined, decorations: readonly Decoration[]) =>
  new MathBlockView(node, view, getPos, decorations)

// ---------------------------------------------------------------------------------------------
// ```math fence: preview under the code like a diagram

class MathFencePreview implements FencePreview, MathSource {
  el: HTMLElement
  code = ''

  constructor(readonly p: FencePanel) {
    this.el = p.pre
    p.pre.id ||= 'mathjax-n' + ++mathCounter
    p.pre.setAttribute('data-math-tag-before', '0')
    p.pre.setAttribute('data-math-tag-after', '0')
    p.pre.setAttribute('data-math-labels', '[]')
    sources.add(this)
  }

  tex() {
    return this.code
  }

  update(code: string) {
    if (code === this.code && this.p.preview.childNodes.length) return
    this.code = code
    scheduleMath(!this.p.preview.childNodes.length)
  }

  apply(r: TexResult) {
    if (!this.code.trim()) {
      this.p.preview.replaceChildren()
      this.p.error.replaceChildren()
      return
    }
    show(this.p.preview, r, this.p.error)
  }

  destroy() {
    sources.delete(this)
    this.p.pre.removeAttribute('data-math-tag-before')
    this.p.pre.removeAttribute('data-math-tag-after')
    this.p.pre.removeAttribute('data-math-labels')
  }
}

registerPreview(['math'], 'md-fences-math md-fences-advanced', (_lang, panel) => new MathFencePreview(panel), () => prefs.markdown.codeMath)
