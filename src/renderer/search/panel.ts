// Search bar #md-searchpanel: Ctrl+F search, Ctrl+H replace, F3 / Shift+F3, Esc closes.
import type { Editor } from '../../editor/editor'
import { clearSearch, defaultOptions, findNext, findPrev, getSearch, goTo, replaceAll, replaceCurrent, setSearch, type SearchOptions } from '../../editor/search'
import { formatNumber, t } from '../../i18n'
import './search.css'

function el<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, ...kids: (Node | string)[]) {
  const e = document.createElement(tag)
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v)
  e.append(...kids)
  return e
}

export interface SearchPanel {
  open(replace?: boolean): void
  close(): void
  /** after a new document was loaded: the editor state was reset */
  refresh(): void
  /** global keys; true when handled */
  handleKey(e: KeyboardEvent): boolean
}

export function initSearchPanel(editor: Editor): SearchPanel {
  const view = editor.view
  const options: SearchOptions = { ...defaultOptions }
  let isOpen = false
  let lastQuery = ''

  const input = el('input', { id: 'search-panel-input', class: 'form-control', type: 'text', role: 'searchbox', placeholder: t('renderer.search.find'), spellcheck: 'false' })
  const replaceInput = el('input', { id: 'search-panel-replace-input', class: 'form-control', type: 'text', placeholder: t('renderer.search.replace'), spellcheck: 'false' })
  const status = el('span', { id: 'search-panel-status' })
  const optBtn = (id: string, label: string, title: string, key: keyof SearchOptions) => {
    const b = el('button', { id, class: 'searchpanel-search-option-btn', type: 'button', title, tabindex: '-1' }, label)
    b.addEventListener('mousedown', (e) => e.preventDefault())
    b.addEventListener('click', () => {
      options[key] = !options[key]
      b.classList.toggle('active', options[key])
      run()
    })
    return b
  }
  const btn = (id: string, label: string, title: string, fn: () => void) => {
    const b = el('button', { id, class: 'btn btn-default', type: 'button', title, tabindex: '-1' }, label)
    b.addEventListener('mousedown', (e) => e.preventDefault())
    b.addEventListener('click', fn)
    return b
  }
  const closeBtn = btn('search-panel-close', '×', t('renderer.search.close'), () => close())
  closeBtn.className = 'close-btn'

  const searchRow = el(
    'div',
    { class: 'ty-search-panel-row' },
    input,
    optBtn('searchpanel-case-option-btn', 'Aa', t('renderer.search.matchCase'), 'caseSensitive'),
    optBtn('searchpanel-word-option-btn', 'W', t('renderer.search.wholeWord'), 'wholeWord'),
    optBtn('searchpanel-regexp-option-btn', '.*', t('renderer.search.regex'), 'regex'),
    status,
    btn('search-panel-prev', '‹', t('renderer.search.previous'), () => step(-1)),
    btn('search-panel-next', '›', t('renderer.search.next'), () => step(1)),
    closeBtn,
  )
  const replaceRow = el(
    'div',
    { class: 'ty-search-panel-row ty-replace-panel-row' },
    replaceInput,
    btn('search-panel-replace-btn', t('renderer.search.replaceOne'), t('renderer.search.replaceOneTitle'), () => {
      replaceCurrent(view, replaceInput.value)
      update()
    }),
    btn('search-panel-replaceall-btn', t('renderer.search.replaceAll'), t('renderer.search.replaceAllTitle'), () => {
      replaceAll(view, replaceInput.value)
      update()
    }),
  )
  const panel = el('div', { id: 'md-searchpanel', class: 'form-inline' }, el('div', { id: 'searchpanel-search-group' }, searchRow, replaceRow))
  panel.hidden = true
  document.body.append(panel)

  function update() {
    const s = getSearch(view.state)
    if (!s.query) status.textContent = ''
    else if (s.error) status.textContent = t('renderer.search.invalid')
    else if (!s.matches.length) status.textContent = t('renderer.search.noMatches')
    else status.textContent = t('renderer.search.position', { i: formatNumber(s.current + 1), n: formatNumber(s.matches.length) })
    status.classList.toggle('empty', !!s.query && !s.matches.length)
    document.querySelector('#write .md-search-select')?.scrollIntoView({ block: 'center', inline: 'nearest' })
  }

  /** (re)run the search from the cursor and jump to the first hit */
  function run() {
    lastQuery = input.value
    setSearch(view, input.value, options, view.state.selection.from)
    if (getSearch(view.state).matches.length) goTo(view, getSearch(view.state).current)
    update()
  }
  function step(dir: 1 | -1) {
    if (!getSearch(view.state).query) return run()
    ;(dir > 0 ? findNext : findPrev)(view)
    update()
  }

  function open(replace = false) {
    const sel = view.state.selection
    if (!sel.empty) {
      const t = view.state.doc.textBetween(sel.from, sel.to, '\n')
      if (t && !t.includes('\n')) input.value = t
    } else if (!input.value) input.value = lastQuery
    isOpen = true
    panel.hidden = false
    panel.classList.toggle('searchpanel-replace-mode', replace)
    replaceRow.hidden = !replace
    ;(replace && input.value ? replaceInput : input).focus()
    input.select()
    run()
  }
  function close() {
    if (!isOpen) return
    isOpen = false
    panel.hidden = true
    clearSearch(view)
    view.focus()
  }

  input.addEventListener('input', run)
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      step(e.shiftKey ? -1 : 1)
    }
  })
  replaceInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      if (e.ctrlKey || e.metaKey) replaceAll(view, replaceInput.value)
      else replaceCurrent(view, replaceInput.value)
      update()
    }
  })

  return {
    open,
    close,
    refresh() {
      if (isOpen) run()
    },
    handleKey(e) {
      const mod = e.ctrlKey || e.metaKey
      const plain = mod && !e.altKey && !e.shiftKey
      if (plain && e.key.toLowerCase() === 'f') open(false)
      else if (plain && e.key.toLowerCase() === 'h') open(true)
      else if (e.key === 'F3' && !mod) {
        if (!isOpen) open(false)
        else step(e.shiftKey ? -1 : 1)
      } else if (e.key === 'Escape' && isOpen) close()
      else return false
      e.preventDefault()
      return true
    },
  }
}
