// Open Quickly (Ctrl+P): fuzzy search over file names of the open folder, recent files and recent folders.

import type { FilesApi } from '../../preload/files'
import type { QuickOpenSource } from '../../main/files/types'
import { baseName, dirName, h, highlighted } from './dom'
import { relativeTo, shortHome } from '../../platform'
import { rankPaths } from './fuzzy'
import { t } from '../../i18n'

interface Item {
  path: string
  kind: 'file' | 'folder'
  positions: number[]
}

export class QuickOpen {
  readonly input = h('input', { class: 'input form-control', type: 'text', placeholder: t('renderer.quickOpen.placeholder'), spellcheck: 'false' })
  readonly listEl = h('div', { id: 'typora-quick-open-list', class: 'typora-quick-open-list' })
  readonly info = h('div', { class: 'typora-quick-open-info' })
  readonly el = h('div', { id: 'typora-quick-open', class: 'modal-dialog', role: 'dialog' }, h('div', { id: 'typora-quick-open-input' }, this.input), this.listEl, this.info)
  private source: QuickOpenSource | null = null
  private items: Item[] = []
  private active = 0
  private returnFocus: Element | null = null

  constructor(private files: FilesApi, private onPick: (path: string, kind: 'file' | 'folder') => void) {
    this.el.hidden = true
    this.input.addEventListener('input', () => this.render())
    this.input.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') this.move(1)
      else if (e.key === 'ArrowUp') this.move(-1)
      else if (e.key === 'Enter') this.pick(this.items[this.active])
      else if (e.key === 'Escape') this.close()
      else return
      e.preventDefault()
    })
    this.input.addEventListener('blur', () => setTimeout(() => {
      if (!this.el.contains(document.activeElement)) this.close()
    }, 150))
  }

  get isOpen() {
    return !this.el.hidden
  }

  async open() {
    this.returnFocus = document.activeElement
    this.el.hidden = false
    this.input.value = ''
    this.input.focus()
    this.info.textContent = t('renderer.quickOpen.loading')
    this.source = await this.files.quickSource()
    this.render()
  }

  close() {
    if (this.el.hidden) return
    this.el.hidden = true
    ;(this.returnFocus as HTMLElement | null)?.focus?.()
  }

  private move(d: number) {
    if (!this.items.length) return
    this.active = (this.active + d + this.items.length) % this.items.length
    this.markActive()
  }

  private markActive() {
    this.listEl.querySelectorAll('.typora-quick-open-item').forEach((el, i) => {
      el.classList.toggle('active', i === this.active)
      if (i === this.active) el.scrollIntoView({ block: 'nearest' })
    })
  }

  private pick(it: Item | undefined) {
    if (!it) return
    this.close()
    this.onPick(it.path, it.kind)
  }

  render() {
    const s = this.source
    if (!s) return
    const q = this.input.value.trim()
    const seen = new Set<string>()
    const uniq = (l: string[]) => l.filter((p) => !seen.has(p) && seen.add(p))
    const rank = (l: string[], limit: number) => (q ? rankPaths(q, l, (p) => p, limit).map((r) => ({ path: r.item, positions: r.positions })) : l.slice(0, limit).map((path) => ({ path, positions: [] })))
    const recent = rank(uniq(s.recentFiles), 8)
    const inFolder = rank(uniq([...s.inFolder, ...s.inRecentFolders]), 40)
    const folders = rank(s.recentFolders, 5)
    const cats: [string, string, { path: string; positions: number[] }[], 'file' | 'folder'][] = [
      ['ty-quick-open-recent-category', t('renderer.quickOpen.recent'), recent, 'file'],
      ['ty-quick-open-infolder-category', s.root ? t('renderer.quickOpen.inFolder', { folder: baseName(s.root) }) : t('renderer.quickOpen.inRecentFolders'), inFolder, 'file'],
      ['ty-quick-open-folder-category', t('renderer.quickOpen.folders'), folders, 'folder'],
    ]
    this.items = []
    this.listEl.replaceChildren()
    for (const [id, title, list, kind] of cats) {
      if (!list.length) continue
      const inner = h('div', { class: 'ty-quick-open-category-list-inner typora-quick-open-list-inner' })
      for (const r of list) {
        const name = baseName(r.path)
        const cut = r.path.length - name.length
        const inRoot = s.root ? relativeTo(dirName(r.path), s.root) : null
        const loc = inRoot !== null ? inRoot || baseName(s.root!) : shortHome(dirName(r.path))
        const index = this.items.length
        const el = h(
          'div',
          { class: 'typora-quick-open-item', 'data-path': r.path },
          h('div', { class: 'typora-quick-open-item-title' }, highlighted(name, r.positions.filter((p) => p >= cut), cut)),
          h('div', { class: 'typora-quick-open-item-path' }, kind === 'folder' ? r.path.replace(/^\/home\/[^/]+/, '~') : loc),
        )
        el.addEventListener('mousedown', (e) => {
          e.preventDefault()
          this.pick(this.items[index])
        })
        inner.append(el)
        this.items.push({ path: r.path, kind, positions: r.positions })
      }
      this.listEl.append(h('div', { id, class: 'ty-quick-open-category' }, h('div', { class: 'ty-quick-open-category-title' }, title), inner))
    }
    this.active = 0
    this.markActive()
    this.info.textContent = this.items.length ? '' : q ? t('renderer.quickOpen.noMatches') : t('renderer.quickOpen.noFiles')
    this.info.hidden = !this.info.textContent
  }
}
