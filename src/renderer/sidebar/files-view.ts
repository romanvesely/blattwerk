// Files tab: list and tree of the opened folder, keyboard, inline rename, drag and drop, context menu.

import type { FileAction, FileEntry, FolderListing, SortOrder } from '../../main/files/types'
import { baseName, dirName, formatTime, h, showMenu, type MenuEntry } from './dom'
import { sortEntries } from './sort'
import { t } from '../../i18n'

export interface FilesHost {
  open(path: string): void
  action(a: FileAction): Promise<void>
  undo(): Promise<void>
  undoLabel(): Promise<string | null>
  copyPath(p: string): void
  showInFolder(p: string): void
  openWindow(p: string): void
  refresh(): void
  openFolderDialog(): void
}

const ICONS = {
  dir: '<path d="M1.5 4.5a1 1 0 0 1 1-1h3.6l1.4 1.5h6a1 1 0 0 1 1 1v6.5a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1z" fill="currentColor" fill-opacity=".25" stroke="currentColor"/>',
  open: '<path d="M1.5 4.5a1 1 0 0 1 1-1h3.6l1.4 1.5h5a1 1 0 0 1 1 1V7H4.3L1.5 12.5z" fill="currentColor" fill-opacity=".15" stroke="currentColor"/><path d="M4.3 7h10.6l-2.6 5.5H1.5z" fill="currentColor" fill-opacity=".3" stroke="currentColor" stroke-linejoin="round"/>',
  file: '<path d="M3.5 1.5h6l3 3v10h-9z" fill="currentColor" fill-opacity=".12" stroke="currentColor" stroke-linejoin="round"/><path d="M9.5 1.5v3h3M5.5 8h5M5.5 10.5h5" stroke="currentColor" fill="none"/>',
}

function icon(kind: keyof typeof ICONS): HTMLElement {
  const span = h('span', { class: 'file-node-icon' })
  span.innerHTML = `<svg viewBox="0 0 16 16" aria-hidden="true">${ICONS[kind]}</svg>`
  return span
}

interface TreeNode {
  entry: FileEntry
  children: TreeNode[]
}

export class FilesView {
  readonly tree = h('div', { id: 'file-library-tree', tabindex: 0, role: 'tree' })
  readonly listChildren = h('div', { id: 'file-library-list-children' })
  readonly list = h('div', { id: 'file-library-list', tabindex: 0, role: 'list' }, this.listChildren)
  readonly empty = h('div', { class: 'bw-files-empty' })
  readonly el = h('div', { id: 'file-library', class: 'sidebar-content-content' }, this.tree, this.list, this.empty)

  listing: FolderListing | null = null
  sort!: SortOrder
  mode: 'list' | 'tree' = 'tree'
  activePath: string | null = null
  private selected: string | null = null
  private expanded = new Set<string>()
  private pendingRename: string | null = null
  private byPath = new Map<string, FileEntry>()

  constructor(private host: FilesHost) {
    for (const box of [this.tree, this.list]) {
      box.addEventListener('keydown', (e) => this.onKey(e))
      box.addEventListener('contextmenu', (e) => {
        e.preventDefault()
        const row = (e.target as HTMLElement).closest<HTMLElement>('[data-path]')
        this.contextMenu(e.clientX, e.clientY, row?.dataset.path ?? this.listing?.root ?? null)
      })
    }
    // drop on empty tree area = move to the root folder
    this.tree.addEventListener('dragover', (e) => {
      if (this.listing) e.preventDefault()
    })
    this.tree.addEventListener('drop', (e) => {
      const target = (e.target as HTMLElement).closest('[data-path]')
      if (target || !this.listing) return
      e.preventDefault()
      this.drop(e, this.listing.root)
    })
  }

  setListing(l: FolderListing | null) {
    const rootChanged = l?.root !== this.listing?.root
    this.listing = l
    this.byPath = new Map(l?.entries.map((e) => [e.path, e]) ?? [])
    if (rootChanged) {
      this.expanded = new Set(l ? [l.root] : [])
      this.selected = null
      if (this.activePath) this.reveal(this.activePath, false, false)
    }
    this.render()
  }

  setActive(path: string | null) {
    this.activePath = path
    if (path) this.reveal(path, false, false)
    this.render()
  }

  /** Expand the folders above `path` (Reveal in File Tree). */
  reveal(path: string, render = true, select = true) {
    if (!this.listing) return
    let d = dirName(path)
    while (d.length >= this.listing.root.length) {
      this.expanded.add(d)
      if (d === this.listing.root) break
      d = dirName(d)
    }
    if (select) this.selected = path
    if (render) this.render()
  }

  renameSoon(path: string) {
    this.pendingRename = path
    this.reveal(path)
  }

  render() {
    const t0 = performance.now()
    this.tree.hidden = this.mode !== 'tree' || !this.listing
    this.list.hidden = this.mode !== 'list' || !this.listing
    if (!this.listing) {
      this.tree.replaceChildren()
      this.listChildren.replaceChildren()
      return
    }
    if (this.mode === 'tree') this.renderTree()
    else this.renderList()
    const files = this.listing.entries.filter((e) => !e.isDir).length
    this.empty.textContent = files ? (this.listing.truncated ? t('renderer.files.tooMany') : '') : t('renderer.files.none')
    this.empty.hidden = !this.empty.textContent
    if (this.pendingRename) {
      const p = this.pendingRename
      const row = this.rowFor(p)
      if (row) {
        this.pendingRename = null
        this.startRename(p)
      }
    }
    this.lastRenderMs = performance.now() - t0
  }
  lastRenderMs = 0

  private rowFor(path: string) {
    const box = this.mode === 'tree' ? this.tree : this.list
    return [...box.querySelectorAll<HTMLElement>('[data-path]')].find((r) => r.dataset.path === path) ?? null
  }

  // ---- list ----

  private renderList() {
    const files = sortEntries(this.listing!.entries.filter((e) => !e.isDir), { ...this.sort, foldersFirst: false })
    const frag = document.createDocumentFragment()
    for (const e of files) {
      const parent = e.rel.includes('/') ? e.rel.slice(0, e.rel.lastIndexOf('/')) : ''
      const summary = [e.title && e.title !== e.name.replace(/\.[^.]+$/, '') ? e.title : '', e.excerpt].filter(Boolean).join(' – ')
      const row = h(
        'div',
        { class: 'file-list-item' + (e.path === this.activePath ? ' active' : '') + (e.path === this.selected ? ' bw-selected' : ''), 'data-path': e.path, draggable: 'true', title: e.path },
        h('div', { class: 'file-list-item-file-name' }, e.name),
        h('div', { class: 'file-list-item-time' }, formatTime(e.mtime)),
        parent ? h('div', { class: 'file-list-item-parent-loc' }, parent) : null,
        h('div', { class: 'file-list-item-summary' }, summary),
      )
      row.addEventListener('click', () => {
        this.selected = e.path
        this.host.open(e.path)
      })
      row.addEventListener('dragstart', (ev) => ev.dataTransfer?.setData('text/x-blattwerk-path', e.path))
      frag.append(row)
    }
    this.listChildren.replaceChildren(frag)
  }

  // ---- tree ----

  private buildTree(): TreeNode {
    const l = this.listing!
    const root: TreeNode = { entry: { path: l.root, rel: '', name: baseName(l.root) || l.root, isDir: true, mtime: 0, ctime: 0 }, children: [] }
    const dirs = new Map<string, TreeNode>([[l.root, root]])
    for (const e of l.entries) if (e.isDir) dirs.set(e.path, { entry: e, children: [] })
    for (const e of l.entries) {
      const parent = dirs.get(dirName(e.path))
      if (!parent) continue
      parent.children.push(e.isDir ? dirs.get(e.path)! : { entry: e, children: [] })
    }
    const sortRec = (n: TreeNode) => {
      const order = new Map(sortEntries(n.children.map((c) => c.entry), this.sort).map((e, i) => [e.path, i]))
      n.children.sort((a, b) => order.get(a.entry.path)! - order.get(b.entry.path)!)
      n.children.forEach(sortRec)
    }
    sortRec(root)
    return root
  }

  private renderTree() {
    const root = this.buildTree()
    this.tree.replaceChildren(this.node(root, 0))
  }

  private node(n: TreeNode, depth: number): HTMLElement {
    const e = n.entry
    const open = e.isDir && this.expanded.has(e.path)
    const cls = ['file-library-node', 'file-tree-node']
    if (open) cls.push('file-node-expanded')
    if (e.path === this.activePath) cls.push('active')
    if (e.path === this.selected) cls.push('bw-selected')
    const content = h(
      'div',
      { class: 'file-node-content', style: `padding-left:${depth * 14 + 6}px` },
      h('span', { class: 'file-node-open-state' }, e.isDir ? (open ? '▾' : '▸') : ''),
      icon(e.isDir ? (open ? 'open' : 'dir') : 'file'),
      h('span', { class: 'file-node-title' }, e.name),
    )
    const el = h('div', { class: cls.join(' '), 'data-path': e.path, 'data-is-directory': String(e.isDir), draggable: depth ? 'true' : null, role: 'treeitem' }, h('div', { class: 'file-node-background' }), content)
    if (e.isDir) {
      const kids = h('div', { class: 'file-node-children' })
      if (open) for (const c of n.children) kids.append(this.node(c, depth + 1))
      el.append(kids)
    }
    content.addEventListener('click', () => {
      this.selected = e.path
      if (e.isDir) this.toggle(e.path)
      else {
        this.host.open(e.path)
        this.render()
      }
    })
    el.addEventListener('dragstart', (ev) => {
      ev.stopPropagation()
      ev.dataTransfer?.setData('text/x-blattwerk-path', e.path)
    })
    if (e.isDir) {
      el.addEventListener('dragover', (ev) => {
        ev.preventDefault()
        ev.stopPropagation()
        el.classList.add('bw-drop-target')
      })
      el.addEventListener('dragleave', () => el.classList.remove('bw-drop-target'))
      el.addEventListener('drop', (ev) => {
        ev.preventDefault()
        ev.stopPropagation()
        el.classList.remove('bw-drop-target')
        this.drop(ev, e.path)
      })
    }
    return el
  }

  private drop(ev: DragEvent, dir: string) {
    const from = ev.dataTransfer?.getData('text/x-blattwerk-path')
    if (from && dirName(from) !== dir && from !== dir) this.host.action({ kind: 'move', path: from, dir })
  }

  toggle(path: string) {
    if (this.expanded.has(path)) this.expanded.delete(path)
    else this.expanded.add(path)
    this.render()
  }

  // ---- keyboard ----

  private visiblePaths(): string[] {
    const box = this.mode === 'tree' ? this.tree : this.list
    return [...box.querySelectorAll<HTMLElement>('[data-path]')].map((r) => r.dataset.path!)
  }

  private onKey(e: KeyboardEvent) {
    if ((e.target as HTMLElement).tagName === 'INPUT') return
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
      e.preventDefault()
      this.host.undo()
      return
    }
    const paths = this.visiblePaths()
    if (!paths.length) return
    let i = this.selected ? paths.indexOf(this.selected) : -1
    const sel = this.selected ? this.byPath.get(this.selected) ?? (this.selected === this.listing?.root ? { isDir: true, path: this.selected } : null) : null
    const select = (p: string) => {
      this.selected = p
      this.render()
      this.rowFor(p)?.scrollIntoView({ block: 'nearest' })
    }
    switch (e.key) {
      case 'ArrowDown':
        select(paths[Math.min(paths.length - 1, i + 1)])
        break
      case 'ArrowUp':
        select(paths[Math.max(0, i - 1)])
        break
      case 'Home':
        select(paths[0])
        break
      case 'End':
        select(paths[paths.length - 1])
        break
      case 'ArrowRight':
        if (this.mode !== 'tree' || !sel?.isDir) return
        if (!this.expanded.has(sel.path)) this.toggle(sel.path)
        else if (paths[i + 1] && dirName(paths[i + 1]) === sel.path) select(paths[i + 1])
        break
      case 'ArrowLeft':
        if (this.mode !== 'tree' || !sel) return
        if (sel.isDir && this.expanded.has(sel.path)) this.toggle(sel.path)
        else if (this.listing && sel.path !== this.listing.root) select(dirName(sel.path))
        break
      case 'Enter':
        if (!sel) return
        if (sel.isDir) this.toggle(sel.path)
        else this.host.open(sel.path)
        break
      case 'F2':
        if (sel && sel.path !== this.listing?.root) this.startRename(sel.path)
        break
      case 'Delete':
        if (sel && sel.path !== this.listing?.root) this.host.action({ kind: 'trash', path: sel.path })
        break
      default:
        return
    }
    e.preventDefault()
  }

  // ---- rename ----

  startRename(path: string) {
    const row = this.rowFor(path)
    const title = row?.querySelector<HTMLElement>('.file-node-title, .file-list-item-file-name')
    if (!row || !title) return
    const name = baseName(path)
    const input = h('input', { class: 'form-control bw-rename-input', value: name })
    title.replaceChildren(input)
    input.focus()
    const dot = name.lastIndexOf('.')
    input.setSelectionRange(0, dot > 0 ? dot : name.length)
    let done = false
    const finish = (commit: boolean) => {
      if (done) return
      done = true
      const v = input.value.trim()
      if (commit && v && v !== name) this.host.action({ kind: 'rename', path, name: v })
      else this.render()
      ;(this.mode === 'tree' ? this.tree : this.list).focus()
    }
    input.addEventListener('keydown', (e) => {
      e.stopPropagation()
      if (e.key === 'Enter') finish(true)
      if (e.key === 'Escape') finish(false)
    })
    input.addEventListener('blur', () => finish(true))
    input.addEventListener('click', (e) => e.stopPropagation())
  }

  // ---- context menu ----

  private async contextMenu(x: number, y: number, path: string | null) {
    const undo = await this.host.undoLabel()
    const entry = path ? this.byPath.get(path) : undefined
    const isRoot = !!this.listing && path === this.listing.root
    const isDir = isRoot || !!entry?.isDir
    const dir = path ? (isDir ? path : dirName(path)) : null
    const items: MenuEntry[] = []
    if (path && !isDir) items.push({ label: t('renderer.files.open'), action: () => this.host.open(path) }, { label: t('renderer.files.openWindow'), action: () => this.host.openWindow(path) }, 'divider')
    if (dir) {
      items.push({ label: t('renderer.files.newFile'), key: 'new-file', action: () => this.host.action({ kind: 'newFile', dir }) })
      items.push({ label: t('renderer.files.newFolder'), key: 'new-folder', action: () => this.host.action({ kind: 'newFolder', dir }) }, 'divider')
    }
    if (path && !isRoot) {
      items.push({ label: t('renderer.files.rename'), key: 'rename', action: () => this.startRename(path) })
      items.push({ label: t('renderer.files.trash'), key: 'trash', action: () => this.host.action({ kind: 'trash', path }) }, 'divider')
    }
    if (path) {
      items.push({ label: t('renderer.files.copyPath'), key: 'copy-path', action: () => this.host.copyPath(path) })
      items.push({ label: t('renderer.files.reveal'), key: 'reveal', action: () => this.host.showInFolder(path) }, 'divider')
    }
    items.push({ label: undo ? t('renderer.files.undoAction', { action: undo }) : t('renderer.files.undo'), key: 'undo', disabled: !undo, action: () => this.host.undo() })
    if (this.listing) items.push({ label: t('renderer.files.refresh'), key: 'refresh', action: () => this.host.refresh() })
    else items.push({ label: t('renderer.files.openFolder'), action: () => this.host.openFolderDialog() })
    showMenu(x, y, items)
  }
}
