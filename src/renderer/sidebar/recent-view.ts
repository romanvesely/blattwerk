// Recently used files and folders, shown in the files tab when no folder is open (or on request).

import type { FilesApi } from '../../preload/files'
import type { Recent, RecentItem } from '../../main/files/types'
import { baseName, formatTime, h } from './dom'
import { t } from '../../i18n'
import { shortHome } from '../../platform'

export class RecentView {
  readonly el = h('div', { id: 'recent-file-panel' })
  recent: Recent = { files: [], folders: [] }

  constructor(private files: FilesApi, private onPick: (path: string, kind: 'file' | 'folder') => void) {}

  set(r: Recent) {
    this.recent = r
    this.render()
  }

  render() {
    const order = (l: RecentItem[]) => [...l].sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || b.time - a.time)
    const section = (title: string, list: RecentItem[], kind: 'file' | 'folder') => {
      const rows = order(list).map((r) => {
        const pin = h('span', { class: 'btn bw-recent-pin' + (r.pinned ? ' active' : ''), title: r.pinned ? t('renderer.recent.unpin') : t('renderer.recent.pin'), role: 'button' }, r.pinned ? '★' : '☆')
        const del = h('span', { class: 'btn bw-recent-remove', title: t('renderer.recent.remove'), role: 'button' }, '×')
        const tr = h(
          'tr',
          { 'data-path': r.path, class: r.pinned ? 'bw-pinned' : null },
          h('td', { class: 'bw-recent-name' }, h('div', {}, baseName(r.path) || r.path), h('div', { class: 'bw-recent-path' }, shortHome(r.path))),
          h('td', { class: 'bw-recent-time' }, formatTime(r.time)),
          h('td', { class: 'bw-recent-actions' }, pin, del),
        )
        tr.addEventListener('click', () => this.onPick(r.path, kind))
        pin.addEventListener('click', async (e) => {
          e.stopPropagation()
          this.set(await this.files.recentOp({ kind: 'pin', list: kind === 'file' ? 'files' : 'folders', path: r.path }))
        })
        del.addEventListener('click', async (e) => {
          e.stopPropagation()
          this.set(await this.files.recentOp({ kind: 'remove', list: kind === 'file' ? 'files' : 'folders', path: r.path }))
        })
        return tr
      })
      return [h('div', { class: 'bw-recent-title' }, title), rows.length ? h('table', { class: 'table' }, h('tbody', {}, ...rows)) : h('div', { class: 'bw-recent-none' }, t('renderer.recent.none'))]
    }
    const open = h('button', { class: 'btn btn-default long-btn' }, t('renderer.recent.openFolder'))
    open.addEventListener('click', () => this.files.openFolderDialog())
    const clear = h('button', { id: 'recent-file-panel-action-btn', class: 'btn btn-default' }, t('renderer.recent.clear'))
    clear.addEventListener('click', async () => this.set(await this.files.recentOp({ kind: 'clear' })))
    this.el.replaceChildren(open, ...section(t('renderer.recent.folders'), this.recent.folders, 'folder'), ...section(t('renderer.recent.files'), this.recent.files, 'file'), h('div', { class: 'bw-recent-footer' }, clear))
  }
}
