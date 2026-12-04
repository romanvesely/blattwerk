// Search across files (Ctrl+Shift+F): field with options on top of the files tab, results grouped by file.

import type { FilesApi } from '../../preload/files'
import type { SearchHit, SearchResult } from '../../main/files/types'
import { h } from './dom'
import { plural, t } from '../../i18n'

export class SearchView {
  readonly input = h('input', { id: 'file-library-search-input', class: 'form-control', type: 'search', placeholder: t('renderer.fileSearch.placeholder'), spellcheck: 'false' })
  private opts = { caseSensitive: false, wholeWord: false, regex: false }
  private optBtn = (id: string, key: keyof SearchView['opts'], label: string, title: string) => {
    const b = h('span', { id, class: 'searchpanel-search-option-btn btn', title, role: 'button' }, label)
    b.addEventListener('mousedown', (e) => {
      e.preventDefault()
      this.opts[key] = !this.opts[key]
      b.classList.toggle('active', this.opts[key])
      this.run()
    })
    return b
  }
  readonly closeBtn = h('span', { id: 'close-outline-filter-btn', class: 'clear-btn-icon', title: t('renderer.fileSearch.close'), role: 'button' }, '×')
  readonly bar = h(
    'div',
    { id: 'file-library-search' },
    this.input,
    h('div', { class: 'bw-search-options' }, this.optBtn('filesearch-case-option-btn', 'caseSensitive', 'Aa', t('renderer.fileSearch.matchCase')), this.optBtn('filesearch-word-option-btn', 'wholeWord', 'W', t('renderer.fileSearch.wholeWord')), this.optBtn('filesearch-regex-option-btn', 'regex', '.*', t('renderer.fileSearch.regex')), this.closeBtn),
  )
  readonly result = h('div', { id: 'file-library-search-result', class: 'sidebar-content-content' })
  private timer = 0
  private seq = 0

  constructor(private files: FilesApi, private onHit: (path: string, hit: SearchHit, range: [number, number]) => void, onClose: () => void) {
    this.input.addEventListener('input', () => {
      clearTimeout(this.timer)
      this.timer = window.setTimeout(() => this.run(), 200)
    })
    this.input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') this.run()
      if (e.key === 'Escape') onClose()
    })
    this.closeBtn.addEventListener('mousedown', (e) => {
      e.preventDefault()
      onClose()
    })
  }

  focus() {
    this.input.focus()
    this.input.select()
  }

  async run() {
    const query = this.input.value
    const n = ++this.seq
    if (!query) {
      this.result.replaceChildren()
      return
    }
    this.result.replaceChildren(spinner())
    const r = await this.files.search({ query, ...this.opts })
    if (n !== this.seq) return
    this.show(r)
  }

  show(r: SearchResult) {
    const out: Node[] = []
    if (r.error) out.push(h('div', { class: 'bw-search-msg' }, r.error))
    else if (!r.files.length) out.push(h('div', { class: 'bw-search-msg' }, t('renderer.fileSearch.noMatches')))
    else out.push(h('div', { class: 'bw-search-msg' }, `${plural('renderer.fileSearch.matches', r.total)} ${plural('renderer.fileSearch.inFiles', r.files.length)}${r.truncated ? ' ' + t('renderer.fileSearch.truncated') : ''}`))
    for (const f of r.files) {
      const slash = f.rel.lastIndexOf('/')
      const lines = h('div', { class: 'bw-search-lines' })
      for (const hit of f.hits) {
        const line = h('div', { class: 'bw-search-line', title: t('renderer.fileSearch.line', { n: hit.line }) }, h('span', { class: 'bw-search-lineno' }, String(hit.line)), lineText(hit))
        line.addEventListener('click', () => this.onHit(f.path, hit, hit.ranges[0] ?? [0, 0]))
        lines.append(line)
      }
      out.push(
        h(
          'div',
          { class: 'file-list-item bw-search-file', 'data-path': f.path },
          h('div', { class: 'file-list-item-file-name' }, f.rel.slice(slash + 1), h('span', { class: 'bw-search-count' }, String(f.hits.length))),
          slash > 0 ? h('div', { class: 'file-list-item-parent-loc' }, f.rel.slice(0, slash)) : null,
          lines,
        ),
      )
    }
    this.result.replaceChildren(...out)
  }
}

/** Line text trimmed around the first match, matches in span.md-search-hit. */
function lineText(hit: SearchHit): DocumentFragment {
  const f = document.createDocumentFragment()
  const start = Math.max(0, (hit.ranges[0]?.[0] ?? 0) - 12)
  let pos = start
  if (start > 0) f.append('…')
  for (const [a, b] of hit.ranges) {
    if (b <= pos) continue
    f.append(hit.text.slice(pos, Math.max(pos, a)))
    f.append(h('span', { class: 'md-search-hit' }, hit.text.slice(Math.max(pos, a), b)))
    pos = b
  }
  f.append(hit.text.slice(pos, pos + 200))
  return f
}

export function spinner() {
  return h('div', { id: 'sidebar-loading-template', class: 'file-list-item' }, h('div', { class: 'typora-search-spinner' }, ...[1, 2, 3, 4, 5].map((i) => h('div', { class: 'rect' + i }))))
}
