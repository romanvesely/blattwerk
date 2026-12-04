// Spell checking in the editor window: wavy underline for unknown words, context
// menu with suggestions, learn and unlearn, language choice in the status bar, optional automatic
// correction. The dictionaries live in the main process (nspell); this side asks about words.

import { Decoration, DecorationSet } from 'prosemirror-view'
import type { Node } from 'prosemirror-model'
import type { Editor } from '../../editor/editor'
import type { BlattwerkApi } from '../../preload/preload'
import { autoCorrection, wordsOf } from './words'
import { t } from '../../i18n'

/** Text blocks whose text is prose (code, math, YAML, raw HTML and link definitions are not). */
const NOT_PROSE = new Set(['meta_block', 'ref_def', 'toc'])
const isProse = (n: Node) => n.isTextblock && !n.type.spec.code && !NOT_PROSE.has(n.type.name)

interface Hit {
  word: string
  from: number
  to: number
}

export function initSpell(editor: Editor, api: BlattwerkApi) {
  const view = editor.view
  let prefs = api.prefs.current().editor
  const lang = () => prefs.spellLanguage
  /** per language: word -> correct? */
  const known = new Map<string, Map<string, boolean>>()
  const cache = () => {
    let m = known.get(lang())
    if (!m) known.set(lang(), (m = new Map()))
    return m
  }
  let decoDoc: Node | null = null
  let decoSet = DecorationSet.empty
  let pending = 0

  /** words per text block; unchanged blocks keep their node, so typing rescans one block */
  const blockWords = new WeakMap<Node, ReturnType<typeof wordsOf>>()
  /** Every checkable word of the document with its position. */
  function hits(doc: Node): Hit[] {
    const out: Hit[] = []
    doc.descendants((n, pos) => {
      if (!n.isTextblock) return true
      if (!isProse(n)) return false
      let ws = blockWords.get(n)
      if (!ws) blockWords.set(n, (ws = wordsOf(n.textContent)))
      for (const w of ws) out.push({ word: w.word, from: pos + 1 + w.from, to: pos + 1 + w.to })
      return false
    })
    return out
  }

  function build(doc: Node): DecorationSet {
    if (!prefs.spellCheck) return DecorationSet.empty
    const c = cache()
    const all = hits(doc)
    if (all.some((h) => !c.has(h.word))) schedule()
    const deco = all
      .filter((h) => c.get(h.word) === false)
      .map((h) => Decoration.inline(h.from, h.to, { class: 'bw-spell-error', 'data-word': h.word }))
    return DecorationSet.create(doc, deco)
  }

  /** Asks the main process about words not seen yet, then redraws. */
  async function check() {
    pending = 0
    if (!prefs.spellCheck) return
    const c = cache()
    const fresh = [...new Set(hits(view.state.doc).map((h) => h.word))].filter((w) => !c.has(w))
    if (fresh.length) {
      const l = lang()
      const wrong = new Set(await api.doc.spellCheck(l, fresh))
      const m = known.get(l)!
      for (const w of fresh) m.set(w, !wrong.has(w))
    }
    redraw()
  }
  const schedule = () => {
    if (!pending) pending = window.setTimeout(check, 250)
  }
  function redraw() {
    decoDoc = null
    view.dispatch(view.state.tr.setMeta('bw-spell', true))
  }

  const prevDispatch = view.props.dispatchTransaction!
  view.setProps({
    decorations(state) {
      if (decoDoc !== state.doc) {
        decoSet = build(state.doc)
        decoDoc = state.doc
      }
      return decoSet
    },
    dispatchTransaction(tr) {
      prevDispatch.call(view, tr)
      if (tr.docChanged && prefs.spellCheck) schedule()
    },
    handleTextInput(v, from, _to, text) {
      if (prefs.spellCheck && prefs.autoCorrect && /^[\s.,;:!?)]$/.test(text)) autoCorrect(from)
      return false
    },
  })

  /** Auto correction: the word before a typed space or punctuation is corrected when the fix is clear. */
  async function autoCorrect(end: number) {
    const $pos = view.state.doc.resolve(end)
    if (!isProse($pos.parent)) return
    const before = $pos.parent.textBetween(0, $pos.parentOffset)
    const w = wordsOf(before).pop()
    if (!w || w.to !== before.length) return
    const from = $pos.start() + w.from
    const ok = cache().get(w.word) ?? !(await api.doc.spellCheck(lang(), [w.word])).length
    cache().set(w.word, ok)
    if (ok) return
    const { suggestions } = await api.doc.spellSuggest(lang(), w.word)
    const s = autoCorrection(w.word, suggestions)
    // only when the word is still there unchanged
    if (!s || view.state.doc.textBetween(from, from + w.word.length) !== w.word) return
    view.dispatch(view.state.tr.insertText(s, from, from + w.word.length))
  }

  // ---- context menu ----
  const menu = document.createElement('ul')
  menu.className = 'dropdown-menu context-menu bw-popup bw-spell-menu'
  menu.setAttribute('role', 'menu')
  menu.hidden = true
  document.body.appendChild(menu)
  const hideMenu = () => (menu.hidden = true)
  document.addEventListener('mousedown', (e) => !menu.contains(e.target as globalThis.Node) && hideMenu(), true)
  document.addEventListener('keydown', (e) => e.key === 'Escape' && hideMenu(), true)
  window.addEventListener('blur', hideMenu)

  function item(label: string, action: () => void, cls = '') {
    const li = document.createElement('li')
    if (cls) li.className = cls
    const a = document.createElement('span')
    a.textContent = label
    a.setAttribute('role', 'menuitem')
    li.appendChild(a)
    li.addEventListener('mousedown', (e) => e.preventDefault())
    li.addEventListener('click', () => {
      hideMenu()
      action()
      view.focus()
    })
    return li
  }

  /** The checkable word at a document position. */
  function wordAt(pos: number): Hit | null {
    const $p = view.state.doc.resolve(pos)
    if (!isProse($p.parent)) return null
    const w = wordsOf($p.parent.textContent).find((x) => x.from <= $p.parentOffset && $p.parentOffset <= x.to)
    return w ? { word: w.word, from: $p.start() + w.from, to: $p.start() + w.to } : null
  }

  const ours = new WeakSet<Event>()
  view.dom.addEventListener('contextmenu', async (e) => {
    // another menu (table) took the click
    if (!prefs.spellCheck || (e.defaultPrevented && !ours.has(e))) return
    const at = view.posAtCoords({ left: e.clientX, top: e.clientY })
    const hit = at ? wordAt(at.pos) : null
    if (!hit) return
    const { suggestions, learned } = await api.doc.spellSuggest(lang(), hit.word)
    const wrong = cache().get(hit.word) === false
    if (!wrong && !learned) return
    menu.replaceChildren()
    if (wrong) {
      if (!suggestions.length) menu.appendChild(item(t('renderer.spell.noSuggestions'), () => {}, 'disabled'))
      for (const s of suggestions) menu.appendChild(item(s, () => view.dispatch(view.state.tr.insertText(s, hit.from, hit.to)), 'bw-spell-suggestion'))
      menu.appendChild(Object.assign(document.createElement('li'), { className: 'divider' }))
      menu.appendChild(item(t('renderer.spell.learn', { word: hit.word }), () => learn(hit.word, true), 'bw-spell-learn'))
    } else menu.appendChild(item(t('renderer.spell.unlearn', { word: hit.word }), () => learn(hit.word, false), 'bw-spell-unlearn'))
    menu.hidden = false
    const r = menu.getBoundingClientRect()
    menu.style.left = Math.min(e.clientX, innerWidth - r.width - 4) + 'px'
    menu.style.top = Math.min(e.clientY, innerHeight - r.height - 4) + 'px'
  })
  // the menu waits for the suggestions: keep Chromium's own menu away meanwhile
  view.dom.addEventListener('contextmenu', (e) => {
    if (!prefs.spellCheck || (e.target as Element).closest?.('figure')) return
    const at = view.posAtCoords({ left: e.clientX, top: e.clientY })
    if (at && wordAt(at.pos)) {
      e.preventDefault()
      ours.add(e)
    }
  }, true)

  async function learn(word: string, on: boolean) {
    await api.doc.spellLearn(word, on)
  }
  api.doc.onSpellChanged(() => {
    known.clear()
    check()
  })

  // ---- language in the status bar ----
  const footer = document.querySelector('footer.ty-footer')
  const btn = document.createElement('div')
  btn.className = 'footer-item footer-item-right footer-btn'
  btn.id = 'footer-spell'
  btn.title = t('renderer.spell.title')
  const list = document.createElement('ul')
  list.className = 'dropdown-menu bw-spell-langs'
  list.id = 'footer-spell-menu'
  const LANGS = ['de-DE', 'en-US'] as const
  function renderFooter() {
    btn.textContent = prefs.spellCheck ? (lang().split('-')[0].toUpperCase()) : 'Abc'
    btn.classList.toggle('bw-spell-off', !prefs.spellCheck)
    list.replaceChildren(
      ...LANGS.map((id) => {
        const li = item(t(`files.dictionary.${id}`), () => api.prefs.set('editor.spellLanguage', id).then(() => api.prefs.set('editor.spellCheck', true)))
        if (prefs.spellCheck && id === lang()) li.classList.add('active')
        return li
      }),
      Object.assign(document.createElement('li'), { className: 'divider' }),
      item(prefs.spellCheck ? t('renderer.spell.turnOff') : t('renderer.spell.turnOn'), () => api.prefs.set('editor.spellCheck', !prefs.spellCheck)),
    )
  }
  btn.addEventListener('click', (e) => {
    e.stopPropagation()
    list.classList.toggle('open')
  })
  list.addEventListener('click', () => list.classList.remove('open'))
  document.addEventListener('click', () => list.classList.remove('open'))
  if (footer) {
    const count = footer.querySelector('#footer-word-count')
    footer.insertBefore(btn, count)
    footer.appendChild(list)
  }
  renderFooter()

  api.prefs.onChange((p) => {
    const changed = p.editor.spellCheck !== prefs.spellCheck || p.editor.spellLanguage !== prefs.spellLanguage
    prefs = p.editor
    if (!changed) return
    renderFooter()
    redraw()
    if (prefs.spellCheck) check()
  })
  if (prefs.spellCheck) check()

  return { check }
}
