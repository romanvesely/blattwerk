// Fenced code as a CodeMirror 5 editor inside the document (node view of `code_block`).
//
// The block's text stays the node's text content, so saving, undo and the case tests work on
// the document as before; the view mirrors it into CodeMirror and sends edits back as
// transactions. DOM: `pre.md-fences.md-end-block.ty-contain-cm.modeLoaded[lang]`
// with `div.CodeMirror.cm-s-inner`, blocks not yet near the visible area as `pre.mock-cm`
// (plain text, editor built on demand), and while the block has the cursor the language field
// `div.code-tooltip.md-tooltip-remove > span.ty-input.ty-cm-lang-input` as last child.

import CodeMirror from 'codemirror'
import 'codemirror/mode/meta.js'
import { Selection, TextSelection, type Command, type EditorState } from 'prosemirror-state'
import type { Node } from 'prosemirror-model'
import type { Decoration, EditorView, NodeView } from 'prosemirror-view'
import { undo, redo } from 'prosemirror-history'
import { schema, cid } from '../schema'
import { buildPanel, previewFor, fenceLang, type FencePreview } from './advanced'
import { loadMode, modeFor, langNames } from './code-langs'
import { codeOptions, prefs } from './options'
import './diagram'
import { t } from '../../i18n'
import { cmMod } from '../../platform'

const T = schema.nodes

/** Blocks whose text is edited in a CodeMirror (code fences, math blocks). */
const isCodeLike = (n: Node) => n.type === T.code_block || n.type === T.math_block

// ---------------------------------------------------------------------------------------------
// leaving the block, shared by CodeMirror keys and the document keymap

/** Cursor before (-1) or after (+1) the block at `pos`; below the last block a new paragraph. */
export function exitBlock(view: EditorView, pos: number, dir: -1 | 1): boolean {
  const { state } = view
  const node = state.doc.nodeAt(pos)
  if (!node) return false
  const tr = state.tr
  let sel: Selection | null
  if (dir < 0) {
    const $before = state.doc.resolve(pos)
    sel = $before.pos > 0 ? Selection.findFrom($before, -1, true) : null
    if (!sel) return false
  } else {
    const after = pos + node.nodeSize
    sel = Selection.findFrom(state.doc.resolve(after), 1, true)
    if (!sel) {
      tr.insert(after, T.paragraph.create())
      sel = TextSelection.create(tr.doc, after + 1)
    }
  }
  view.dispatch(tr.setSelection(sel).scrollIntoView())
  view.focus()
  return true
}

/** Inserts an empty paragraph after `pos` when the block there is the last child of its parent. */
function trailingParagraph(tr: import('prosemirror-state').Transaction, blockPos: number) {
  const $pos = tr.doc.resolve(blockPos)
  const node = tr.doc.nodeAt(blockPos)!
  if ($pos.index() === $pos.parent.childCount - 1) tr.insert(blockPos + node.nodeSize, T.paragraph.create())
}

/** Replaces the paragraph around the cursor with `block` (cursor inside it), or inserts after it. */
export function placeBlock(state: EditorState, block: Node, replace: boolean) {
  const { $from } = state.selection
  const start = $from.before()
  const end = $from.after()
  const tr = state.tr
  const at = replace ? start : end
  if (replace) tr.replaceWith(start, end, block)
  else tr.insert(end, block)
  trailingParagraph(tr, at)
  tr.setSelection(TextSelection.create(tr.doc, at + 1 + block.content.size))
  return tr.scrollIntoView()
}

const FENCE = /^(`{3,})([^`]*)$|^(~{3,})(.*)$/

// --- default language for new blocks ---------------------------------------------------

const LAST_KEY = 'blattwerk.lastCodeLanguage'
let lastLang: string | null = null

/** Remembers the language a block was given last (for the default "last"). */
export function rememberLang(info: string) {
  const lang = fenceLang(info)
  if (!lang) return
  lastLang = lang
  try {
    localStorage.setItem(LAST_KEY, lang)
  } catch {
    // no storage (tests, blocked): this window only
  }
}

function lastUsed(): string {
  if (lastLang === null) {
    try {
      lastLang = localStorage.getItem(LAST_KEY) ?? ''
    } catch {
      lastLang = ''
    }
  }
  return lastLang
}

/** Info string for a new block without one: the default language when it applies to this way in. */
export function defaultLang(via: 'markdown' | 'menu'): string {
  const { defaultCodeLanguage: lang, defaultCodeLanguageWhen: when } = prefs.editor
  if (when !== 'both' && when !== via) return ''
  const name = lang.trim()
  return name.toLowerCase() === 'last' ? lastUsed() : name
}

/** Enter at the end of a paragraph "```lang" / "~~~lang": a code block with that fence and info. */
export const enterFence: Command = (state, dispatch) => {
  const { $from, empty } = state.selection
  if (!empty || $from.parent.type !== T.paragraph || $from.parentOffset !== $from.parent.content.size) return false
  const m = FENCE.exec($from.parent.textContent)
  if (!m) return false
  const fence = m[1] ?? m[3]
  const info = (m[2] ?? m[4]).trim() || defaultLang('markdown')
  if (dispatch) {
    rememberLang(info)
    dispatch(placeBlock(state, T.code_block.create({ fence, info }), true))
  }
  return true
}

/** Ctrl+Shift+K: a code block in place of an empty paragraph, else after the block with the cursor. */
export function insertCodeBlock(fence: () => string): Command {
  return (state, dispatch) => {
    const { $from } = state.selection
    if (!$from.parent.isTextblock || $from.parent.type.spec.code) return false
    if (dispatch) {
      const empty = $from.parent.type === T.paragraph && $from.parent.content.size === 0
      dispatch(placeBlock(state, T.code_block.create({ fence: fence(), info: defaultLang('menu') }), empty))
    }
    return true
  }
}

// ---------------------------------------------------------------------------------------------
// keys while the document (not CodeMirror) holds a selection inside a code block: the case
// tests drive the editor this way, and it is the fallback before an editor exists

const views = new WeakMap<EditorView, Set<CodeBlockView>>()

function viewAt(view: EditorView, pos: number): CodeBlockView | undefined {
  for (const v of views.get(view) ?? []) if (v.pos() === pos) return v
  return undefined
}

function inCode(state: EditorState) {
  const { $from, $to } = state.selection
  if (!$from.sameParent($to) || !isCodeLike($from.parent)) return null
  const text = $from.parent.textContent
  const off = $from.parentOffset
  const lineStart = text.lastIndexOf('\n', off - 1) + 1
  const nl = text.indexOf('\n', off)
  return { $from, text, off, lineStart, lineEnd: nl < 0 ? text.length : nl, pos: $from.before() }
}

function lineMove(dir: -1 | 1): Command {
  return (state, dispatch, view) => {
    const c = inCode(state)
    if (!c || !view) return false
    const col = c.off - c.lineStart
    if (dir < 0) {
      if (c.lineStart === 0) return exitBlock(view, c.pos, -1)
      const prevStart = c.text.lastIndexOf('\n', c.lineStart - 2) + 1
      const target = Math.min(prevStart + col, c.lineStart - 1)
      dispatch?.(state.tr.setSelection(TextSelection.create(state.doc, c.$from.start() + target)))
      return true
    }
    if (c.lineEnd === c.text.length) {
      // last line: on to the language field, without one out of the block
      const v = viewAt(view, c.pos)
      if (v?.focusLang()) return true
      return exitBlock(view, c.pos, 1)
    }
    const nextEnd = c.text.indexOf('\n', c.lineEnd + 1)
    const target = Math.min(c.lineEnd + 1 + col, nextEnd < 0 ? c.text.length : nextEnd)
    dispatch?.(state.tr.setSelection(TextSelection.create(state.doc, c.$from.start() + target)))
    return true
  }
}

const sideExit = (dir: -1 | 1): Command => (state, _dispatch, view) => {
  const c = inCode(state)
  if (!c || !view || !state.selection.empty) return false
  if (dir < 0 ? c.off !== 0 : c.off !== c.text.length) return false
  return exitBlock(view, c.pos, dir)
}

/** Ctrl+A in a code block selects only the block. */
const selectBlock: Command = (state, dispatch) => {
  const c = inCode(state)
  if (!c) return false
  const start = c.$from.start()
  dispatch?.(state.tr.setSelection(TextSelection.create(state.doc, start, start + c.text.length)))
  return true
}

/** Backspace in an empty code block turns it back into a paragraph. */
const unfence: Command = (state, dispatch) => {
  const c = inCode(state)
  if (!c || c.text !== '') return false
  if (dispatch) {
    const tr = state.tr.replaceWith(c.pos, c.pos + c.$from.parent.nodeSize, T.paragraph.create())
    dispatch(tr.setSelection(TextSelection.create(tr.doc, c.pos + 1)))
  }
  return true
}

export const codeKeys: Record<string, Command> = {
  ArrowUp: lineMove(-1),
  ArrowDown: lineMove(1),
  ArrowLeft: sideExit(-1),
  ArrowRight: sideExit(1),
  'Mod-a': selectBlock,
  Backspace: unfence,
}

// ---------------------------------------------------------------------------------------------
// the node view

/** Smallest single replacement turning `a` into `b`, or null if equal. */
export function diff(a: string, b: string): { from: number; to: number; text: string } | null {
  if (a === b) return null
  let start = 0
  while (start < a.length && start < b.length && a.charCodeAt(start) === b.charCodeAt(start)) start++
  let endA = a.length
  let endB = b.length
  while (endA > start && endB > start && a.charCodeAt(endA - 1) === b.charCodeAt(endB - 1)) {
    endA--
    endB--
  }
  return { from: start, to: endA, text: b.slice(start, endB) }
}

let io: IntersectionObserver | null = null
const pending = new WeakMap<Element, () => void>()
function whenNear(el: HTMLElement, fn: () => void) {
  if (!codeOptions.lazy || typeof IntersectionObserver === 'undefined') return fn()
  io ??= new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue
        io!.unobserve(e.target)
        const f = pending.get(e.target)
        pending.delete(e.target)
        f?.()
      }
    },
    { rootMargin: '800px 0px' },
  )
  pending.set(el, fn)
  io.observe(el)
}

export interface CodeViewHooks {
  /** extra CodeMirror keys (math: Ctrl+Enter) */
  keys?: (v: CodeBlockView) => CodeMirror.KeyMap
}

export class CodeBlockView implements NodeView {
  dom: HTMLElement
  cm: CodeMirror.Editor | null = null
  node: Node
  updating = false
  focused = false
  tooltip: HTMLElement | null = null
  langInput: HTMLElement | null = null
  langMenu: HTMLElement | null = null
  langPick = -1
  preview: FencePreview | null = null
  previewKey = ''
  previewClass = ''
  mode = ''
  destroyed = false

  constructor(
    node: Node,
    readonly view: EditorView,
    readonly getPos: () => number | undefined,
    decorations: readonly Decoration[],
  ) {
    this.node = node
    const pre = (this.dom = document.createElement('pre'))
    pre.className = 'md-fences md-end-block'
    pre.setAttribute('cid', cid())
    pre.setAttribute('mdtype', 'fences')
    pre.setAttribute('spellcheck', 'false')
    pre.setAttribute('contenteditable', 'false')
    if (codeOptions.lineNumbers) pre.classList.add('md-fences-with-lineno')
    this.syncLang()
    if (!views.has(view)) views.set(view, new Set())
    views.get(view)!.add(this)
    pre.addEventListener('mousedown', (e) => this.onMouseDown(e))
    pre.addEventListener('contextmenu', (e) => this.onContextMenu(e))
    this.focused = decorations.some(isFocus)
    if (this.focused || this.previewClass) this.ensureCM()
    else {
      this.showMock()
      whenNear(pre, () => this.ensureCM())
    }
    this.syncTooltip()
  }

  pos() {
    return this.getPos()
  }

  get info(): string {
    return this.node.attrs.info ?? ''
  }

  // --- CodeMirror ---------------------------------------------------------------------------

  showMock() {
    const pre = this.dom
    pre.classList.add('mock-cm')
    const text = this.node.textContent
    pre.prepend(text ? document.createTextNode(text) : document.createElement('br'))
  }

  ensureCM(): CodeMirror.Editor {
    if (this.cm) return this.cm
    const pre = this.dom
    if (pre.classList.contains('mock-cm')) {
      pre.classList.remove('mock-cm')
      const first = pre.firstChild
      if (first && (first.nodeType === 3 || first.nodeName === 'BR')) first.remove()
    }
    const cm = CodeMirror(
      (el) => pre.prepend(el),
      {
        value: this.node.textContent,
        theme: 'inner',
        lineNumbers: codeOptions.lineNumbers,
        lineWrapping: codeOptions.lineWrapping,
        tabSize: codeOptions.indent,
        indentUnit: codeOptions.indent,
        indentWithTabs: false,
        viewportMargin: Infinity,
        scrollbarStyle: 'null',
        extraKeys: this.cmKeys(),
        mode: 'text/plain',
      },
    )
    this.cm = cm
    // built before the view put the block into the page: draw again once it is there
    if (!pre.isConnected) queueMicrotask(() => !this.destroyed && cm.refresh())
    const wrap = cm.getWrapperElement()
    wrap.classList.add('cm-s-null-scroll')
    wrap.setAttribute('lang', fenceLang(this.info))
    pre.classList.add('ty-contain-cm')
    cm.on('changes', () => {
      if (!this.updating) this.valueChanged()
      if (cm.hasFocus()) this.forwardSelection()
    })
    cm.on('cursorActivity', () => {
      if (!this.updating && cm.hasFocus()) this.forwardSelection()
    })
    cm.on('focus', () => this.forwardSelection())
    this.applyMode()
    return cm
  }

  applyMode() {
    const lang = fenceLang(this.info)
    const info = modeFor(lang)
    this.dom.classList.toggle('modeLoaded', !!this.cm)
    if (!this.cm) return
    this.cm.getWrapperElement().setAttribute('lang', lang)
    const spec = info?.mime ?? info?.mode ?? null
    if (spec === this.mode) return
    this.mode = spec ?? ''
    if (!info) {
      this.cm.setOption('mode', 'text/plain')
      return
    }
    loadMode(info.mode).then(() => {
      if (this.destroyed || this.mode !== (spec ?? '')) return
      this.cm?.setOption('mode', spec ?? 'text/plain')
    })
  }

  cmKeys(): CodeMirror.KeyMap {
    const edge = (dir: -1 | 1) => (cm: CodeMirror.Editor) => {
      if (cm.somethingSelected()) return CodeMirror.Pass
      const cur = cm.getCursor()
      const moved = cm.findPosV(cur, dir, 'line') as CodeMirror.Position & { hitSide?: boolean }
      if (!moved.hitSide) return CodeMirror.Pass
      if (dir > 0 && this.focusLang()) return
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
    const keys: CodeMirror.KeyMap = {
      Up: edge(-1),
      Down: edge(1),
      Left: side(-1),
      Right: side(1),
      [`${mod}-Z`]: run(undo),
      [`Shift-${mod}-Z`]: run(redo),
      [`${mod}-Y`]: run(redo),
      // indentation with spaces of the chosen width
      Tab: (cm) => (cm.somethingSelected() ? cm.execCommand('indentMore') : cm.execCommand('insertSoftTab')),
      'Shift-Tab': (cm) => cm.execCommand(codeOptions.shiftTabAuto ? 'indentAuto' : 'indentLess'),
      Backspace: (cm) => {
        if (cm.getValue() !== '') return CodeMirror.Pass
        unfence(this.view.state, this.view.dispatch)
        this.view.focus()
      },
    }
    return { ...keys, ...(this.hooks().keys?.(this) ?? {}) }
  }

  hooks(): CodeViewHooks {
    return {}
  }

  exit(dir: -1 | 1) {
    const pos = this.getPos()
    if (pos !== undefined) exitBlock(this.view, pos, dir)
  }

  forwardSelection() {
    // CodeMirror reports the cursor before the change: the text goes first
    if (!this.updating) this.valueChanged()
    const cm = this.cm
    const pos = this.getPos()
    if (!cm || pos === undefined || this.destroyed) return
    const state = this.view.state
    const offset = pos + 1
    const anchor = cm.indexFromPos(cm.getCursor('anchor')) + offset
    const head = cm.indexFromPos(cm.getCursor('head')) + offset
    const sel = TextSelection.create(state.doc, anchor, head)
    if (!sel.eq(state.selection)) this.view.dispatch(state.tr.setSelection(sel))
  }

  valueChanged() {
    const pos = this.getPos()
    if (!this.cm || pos === undefined) return
    const change = diff(this.node.textContent, this.cm.getValue())
    if (!change) return
    const start = pos + 1
    const tr = this.view.state.tr.replaceWith(start + change.from, start + change.to, change.text ? schema.text(change.text) : [])
    this.view.dispatch(tr)
  }

  setSelection(anchor: number, head: number) {
    const cm = this.ensureCM()
    if (this.destroyed) return
    this.updating = true
    cm.focus()
    cm.setSelection(cm.posFromIndex(anchor), cm.posFromIndex(head))
    this.updating = false
  }

  selectNode() {
    this.ensureCM().focus()
  }

  onMouseDown(e: MouseEvent) {
    if (this.cm || (e.target as Element).closest?.('.code-tooltip, .md-diagram-panel')) return
    // a mock block: build the editor and put the cursor at the end
    e.preventDefault()
    const pos = this.getPos()
    if (pos === undefined) return
    const end = pos + 1 + this.node.content.size
    this.view.dispatch(this.view.state.tr.setSelection(TextSelection.create(this.view.state.doc, end)))
    this.setSelection(this.node.content.size, this.node.content.size)
  }

  // --- document -> view ---------------------------------------------------------------------

  update(node: Node, decorations: readonly Decoration[]): boolean {
    if (node.type !== this.node.type) return false
    const oldInfo = this.info
    this.node = node
    if (node.attrs.info !== oldInfo) this.syncLang()
    const text = node.textContent
    if (this.cm) {
      const change = diff(this.cm.getValue(), text)
      if (change) {
        this.updating = true
        this.cm.replaceRange(change.text, this.cm.posFromIndex(change.from), this.cm.posFromIndex(change.to))
        this.updating = false
      }
    } else if (this.dom.classList.contains('mock-cm')) {
      const first = this.dom.firstChild
      if (first) first.remove()
      this.dom.prepend(text ? document.createTextNode(text) : document.createElement('br'))
    }
    this.preview?.update(text)
    this.focused = decorations.some(isFocus)
    if (this.focused) this.ensureCM()
    this.syncTooltip()
    return true
  }

  /** Language attribute, editor mode and preview panel follow the info string. */
  syncLang() {
    const lang = fenceLang(this.info)
    this.dom.setAttribute('lang', lang)
    const entry = previewFor(this.info)
    const key = entry ? lang.toLowerCase() : ''
    if (key !== this.previewKey) {
      this.preview?.destroy()
      this.preview = null
      this.dom.querySelector(':scope > .md-diagram-panel')?.remove()
      if (this.previewClass) this.dom.classList.remove(...this.previewClass.split(' '))
      this.previewClass = ''
      this.previewKey = key
      if (entry) {
        this.previewClass = entry.preClass
        this.dom.classList.add(...entry.preClass.split(' '))
        const panel = buildPanel(this.dom)
        this.preview = entry.factory(lang, panel)
        this.preview?.update(this.node.textContent)
      }
    }
    this.applyMode()
  }

  // --- language field -------------------------------------------------------------------------

  syncTooltip() {
    if (this.focused && !this.tooltip) this.showTooltip()
    else if (!this.focused && this.tooltip && document.activeElement !== this.langInput) this.hideTooltip()
  }

  showTooltip() {
    const tip = document.createElement('div')
    tip.className = 'code-tooltip md-tooltip-remove'
    tip.setAttribute('align', 'right')
    tip.setAttribute('contenteditable', 'false')
    const input = document.createElement('span')
    input.className = 'ty-input ty-input-after ty-cm-lang-input'
    input.setAttribute('contenteditable', '')
    input.setAttribute('tabindex', '-1')
    input.setAttribute('autocorrect', 'off')
    input.setAttribute('placeholder', t('renderer.code.language'))
    input.textContent = this.info
    input.addEventListener('input', () => this.langTyped())
    input.addEventListener('keydown', (e) => this.langKey(e))
    input.addEventListener('blur', () => {
      this.closeLangMenu()
      if (!this.focused) this.hideTooltip()
    })
    tip.appendChild(input)
    const panel = this.dom.querySelector(':scope > .md-diagram-panel')
    this.dom.insertBefore(tip, panel)
    this.tooltip = tip
    this.langInput = input
  }

  hideTooltip() {
    this.tooltip?.remove()
    this.tooltip = null
    this.langInput = null
    this.langMenu = null
  }

  /** Focus the language field (cursor at its end). False if the block has none. */
  focusLang(): boolean {
    if (!this.tooltip) {
      this.focused = true
      this.showTooltip()
    }
    const input = this.langInput!
    input.focus()
    const sel = document.getSelection?.()
    if (sel && typeof sel.selectAllChildren === 'function') {
      try {
        sel.selectAllChildren(input)
        sel.collapseToEnd()
      } catch {
        // jsdom without selection support
      }
    }
    return true
  }

  langTyped() {
    const pos = this.getPos()
    const input = this.langInput
    if (pos === undefined || !input) return
    const info = (input.textContent ?? '').replace(/\n/g, ' ').trim()
    if (info !== this.info) {
      this.view.dispatch(this.view.state.tr.setNodeMarkup(pos, null, { ...this.node.attrs, info }))
      rememberLang(info)
    }
    this.openLangMenu(info)
  }

  setLang(name: string) {
    if (!this.langInput) return
    this.langInput.textContent = name
    this.langTyped()
    this.closeLangMenu()
  }

  openLangMenu(prefix: string) {
    this.closeLangMenu()
    const p = prefix.toLowerCase()
    if (!p || !this.tooltip) return
    const hits = langNames().filter((n) => n.toLowerCase().startsWith(p) && n.toLowerCase() !== p).slice(0, 8)
    if (!hits.length) return
    const ul = document.createElement('ul')
    ul.className = 'bw-lang-menu dropdown-menu'
    for (const name of hits) {
      const li = document.createElement('li')
      li.textContent = name
      li.addEventListener('mousedown', (e) => {
        e.preventDefault()
        this.setLang(name)
      })
      ul.appendChild(li)
    }
    this.tooltip.appendChild(ul)
    this.langMenu = ul
    this.langPick = -1
  }

  closeLangMenu() {
    this.langMenu?.remove()
    this.langMenu = null
    this.langPick = -1
  }

  pickLang(d: number) {
    const items = [...(this.langMenu?.children ?? [])]
    if (!items.length) return false
    this.langPick = (this.langPick + d + items.length) % items.length
    items.forEach((li, i) => li.classList.toggle('active', i === this.langPick))
    return true
  }

  langKey(e: KeyboardEvent) {
    const items = [...(this.langMenu?.children ?? [])]
    const stop = () => {
      e.preventDefault()
      e.stopPropagation()
    }
    switch (e.key) {
      case 'ArrowDown':
        stop()
        if (!this.pickLang(1)) this.exit(1)
        return
      case 'ArrowUp':
        stop()
        if (!this.pickLang(-1)) this.backToCode(false)
        return
      case 'Tab':
        stop()
        if (items.length) this.setLang(items[Math.max(0, this.langPick)].textContent ?? '')
        return
      case 'Enter':
        stop()
        if (this.langPick >= 0 && items[this.langPick]) this.setLang(items[this.langPick].textContent ?? '')
        else this.backToCode(true)
        return
      case 'Escape':
        stop()
        if (this.langMenu) this.closeLangMenu()
        else this.backToCode(true)
        return
    }
  }

  /** From the language field back into the code (end of it, or where the cursor was). */
  backToCode(end: boolean) {
    this.closeLangMenu()
    const cm = this.ensureCM()
    cm.focus()
    if (end) cm.setCursor(cm.posFromIndex(cm.getValue().length))
  }

  // --- context menu -------------------------------------------------------------------------

  onContextMenu(e: MouseEvent) {
    if ((e.target as Element).closest?.('.md-diagram-panel')) return
    e.preventDefault()
    showMenu(e.clientX, e.clientY, [[t('renderer.code.copy'), () => copyText(this.node.textContent)]])
  }

  // --- view lifecycle -----------------------------------------------------------------------

  stopEvent() {
    return true
  }

  ignoreMutation() {
    return true
  }

  destroy() {
    this.destroyed = true
    this.preview?.destroy()
    views.get(this.view)?.delete(this)
    if (io) {
      io.unobserve(this.dom)
      pending.delete(this.dom)
    }
  }
}

const isFocus = (d: Decoration) => !!(d as unknown as { spec: { focus?: boolean } }).spec.focus

async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text)
  } catch {
    const ta = document.createElement('textarea')
    ta.value = text
    document.body.appendChild(ta)
    ta.select()
    document.execCommand('copy')
    ta.remove()
  }
}

let menu: HTMLElement | null = null
function closeMenu() {
  menu?.remove()
  menu = null
}

/** Small context menu (same look as the diagram menu). */
export function showMenu(x: number, y: number, items: [string, () => void][]) {
  closeMenu()
  const ul = document.createElement('ul')
  ul.className = 'dropdown-menu bw-diagram-menu'
  for (const [label, fn] of items) {
    const li = document.createElement('li')
    const a = document.createElement('a')
    a.textContent = label
    li.appendChild(a)
    li.addEventListener('mousedown', (e) => {
      e.preventDefault()
      closeMenu()
      fn()
    })
    ul.appendChild(li)
  }
  ul.style.left = x + 'px'
  ul.style.top = y + 'px'
  document.body.appendChild(ul)
  menu = ul
  setTimeout(() => document.addEventListener('mousedown', closeMenu, { once: true }))
}

export const codeView = (node: Node, view: EditorView, getPos: () => number | undefined, decorations: readonly Decoration[]) =>
  new CodeBlockView(node, view, getPos, decorations)
