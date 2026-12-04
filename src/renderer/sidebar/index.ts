// Sidebar: #typora-sidebar with outline, file list, file tree and search; Open Quickly; recent items.
// Wired into the renderer by initSidebar(); everything else stays in this folder.

import { TextSelection } from 'prosemirror-state'
import type { Editor } from '../../editor/editor'
import type { BlattwerkApi } from '../../preload/preload'
import type { SidebarSettings } from '../../main/files/settings'
import type { FileAction, FolderListing, SearchHit, SortKey } from '../../main/files/types'
import { baseName, dirName, h, isInside, showMenu, type MenuEntry } from './dom'
import { OutlineView } from './outline-view'
import { FilesView } from './files-view'
import { QuickOpen } from './quick-open'
import { SearchView } from './search-view'
import { RecentView } from './recent-view'
import { t } from '../../i18n'
import './sidebar.css'

export interface Sidebar {
  /** commands from the app menu; true when the sidebar handled it */
  handleCommand(cmd: string): boolean
  /** open a markdown file in this window (asks about unsaved changes); true when it is open */
  openDoc(path: string): Promise<boolean>
}

export function initSidebar(editor: Editor, api: BlattwerkApi): Sidebar {
  const files = api.files
  const body = document.body
  let cfg: SidebarSettings = {
    visible: false,
    view: 'tree',
    sort: { key: 'natural', desc: false, foldersFirst: true },
    filter: { showHidden: false, allFiles: false, glob: '' },
    outlineFlat: false,
  }
  let tab: 'files' | 'outline' = 'files'
  let searching = false
  let showRecent = false
  let currentPath: string | null = null
  let root: string | null = null

  // ---- parts ----
  const outline = new OutlineView(editor)
  const filesView = new FilesView({
    open: (p) => openDoc(p),
    action: (a) => runAction(a),
    undo: () => undo(),
    undoLabel: () => files.undoLabel(),
    copyPath: (p) => files.copyPath(p),
    showInFolder: (p) => files.showInFolder(p),
    openWindow: (p) => files.openWindow(p),
    refresh: async () => setListing(await files.relist()),
    openFolderDialog: () => files.openFolderDialog(),
  })
  const recent = new RecentView(files, (p, kind) => (kind === 'folder' ? openFolder(p) : openDoc(p)))
  const search = new SearchView(files, (p, hit, range) => openDoc(p, { hit, range }), () => setSearching(false))
  const quick = new QuickOpen(files, (p, kind) => (kind === 'folder' ? openFolder(p) : openDoc(p)))

  const tabBtn = (id: string, which: 'files' | 'outline', label: string) => {
    const b = h('div', { id, class: 'sidebar-tab-btn info-panel-tab', role: 'tab', 'data-tab': which }, h('span', { class: 'sidebar-tab' }, label))
    b.addEventListener('click', () => setView(which === 'files' ? cfg.view === 'outline' ? 'tree' : cfg.view : 'outline'))
    return b
  }
  const tabs = h('div', { class: 'sidebar-tabs info-panel-tab-wrapper', role: 'tablist' }, tabBtn('info-panel-tab-file', 'files', t('renderer.sidebar.files')), tabBtn('info-panel-tab-outline', 'outline', t('renderer.sidebar.outline')))
  const unpin = h('span', { id: 'pin-outline-btn', class: 'btn', title: t('renderer.sidebar.unpinOutline'), role: 'button' }, '📌')
  unpin.addEventListener('click', () => setPinned(false))
  const pinTitle = h('div', { class: 'outline-title-wrapper' }, h('span', { class: 'outline-title' }, t('renderer.sidebar.outline')), unpin)
  const folderTitle = h('div', { class: 'bw-folder-title', title: '' })
  const globInput = h('input', { id: 'bw-glob-input', class: 'form-control', type: 'text', placeholder: t('renderer.sidebar.globPlaceholder'), spellcheck: 'false' })
  const globBar = h('div', { class: 'bw-glob-bar' }, globInput)
  globBar.hidden = true
  const msg = h('div', { class: 'bw-sidebar-msg', role: 'status' })
  msg.hidden = true
  const content = h('div', { id: 'sidebar-content' }, search.bar, search.result, outline.el, h('div', { class: 'bw-files-pane' }, folderTitle, globBar, filesView.el, recent.el))

  const footerBtn = (id: string, label: string, title: string, fn: (e: MouseEvent) => void, extra = '') => {
    const b = h('span', { id, class: 'sidebar-footer-item btn ' + extra, title, role: 'button' }, label)
    b.addEventListener('click', fn)
    return b
  }
  const sortBtn = footerBtn('ty-sidebar-sort-btn', '⇅', t('renderer.sidebar.sortAndFilter'), (e) => sortMenu(e), 'ty-side-sort-btn')
  const footer = h(
    'div',
    { id: 'ty-sidebar-footer', class: 'sidebar-footer' },
    footerBtn('sidebar-new-file-btn', '+', t('renderer.sidebar.newFile'), () => root && runAction({ kind: 'newFile', dir: root }), 'bw-files-only'),
    footerBtn('sidebar-files-mode-btn', '☰', t('renderer.sidebar.listOrTree'), () => setView(cfg.view === 'tree' ? 'list' : 'tree'), 'bw-files-only'),
    footerBtn('sidebar-outline-mode-btn', '≡', t('renderer.sidebar.flatOrCollapsible'), () => {
      cfg.outlineFlat = !cfg.outlineFlat
      outline.setFlat(cfg.outlineFlat)
      save()
    }, 'bw-outline-only'),
    footerBtn('sidebar-outline-collapse-btn', '⊟', t('renderer.sidebar.collapseAll'), (() => {
      let collapse = true
      return () => {
        outline.collapseAll(collapse)
        collapse = !collapse
      }
    })(), 'bw-outline-only'),
    footerBtn('sidebar-outline-pin-btn', '📌', t('renderer.sidebar.pinOutline'), () => setPinned(!body.classList.contains('pin-outline')), 'bw-outline-only'),
    h('span', { class: 'bw-footer-space' }),
    sortBtn,
  )
  const sidebar = h('div', { id: 'typora-sidebar', class: 'stopselect dropmenu sidebar-menu', role: 'menu' }, pinTitle, tabs, content, msg, footer)
  // siblings of the content wrapper in body, never inside it
  const write = document.getElementById('write')!
  const host = write.closest('content') ?? write
  host.parentNode!.insertBefore(sidebar, host)
  host.parentNode!.insertBefore(quick.el, host)
  body.classList.add('typora-node')

  // ---- state → DOM ----
  function apply() {
    body.classList.toggle('bw-sidebar-open', cfg.visible)
    body.classList.toggle('active-tab-files', tab === 'files')
    body.classList.toggle('active-tab-outline', tab === 'outline')
    body.classList.toggle('bw-sidebar-search', searching && tab === 'files')
    sidebar.hidden = !cfg.visible
    outline.el.hidden = tab !== 'outline'
    for (const b of tabs.children) b.classList.toggle('active', (b as HTMLElement).dataset.tab === tab)
    const pane = content.querySelector<HTMLElement>('.bw-files-pane')!
    pane.hidden = tab !== 'files' || searching
    search.bar.hidden = search.result.hidden = tab !== 'files' || !searching
    filesView.mode = cfg.view === 'list' ? 'list' : 'tree'
    const noFolder = !root || showRecent
    recent.el.hidden = !noFolder
    filesView.el.hidden = noFolder
    folderTitle.hidden = !root || showRecent
    folderTitle.textContent = root ? baseName(root) : ''
    folderTitle.title = root ?? ''
    filesView.render()
    sortBtn.hidden = tab !== 'files'
  }

  function save() {
    files.saveSidebar({ visible: cfg.visible, view: cfg.view, sort: cfg.sort, outlineFlat: cfg.outlineFlat })
  }

  function setVisible(v: boolean) {
    cfg.visible = v
    apply()
    save()
  }

  function setView(v: SidebarSettings['view']) {
    cfg.visible = true
    tab = v === 'outline' ? 'outline' : 'files'
    if (v !== 'outline') cfg.view = v
    else if (body.classList.contains('pin-outline')) tab = 'outline'
    showRecent = false
    if (v !== 'outline') searching = false
    apply()
    save()
    if (v === 'outline') outline.refresh()
  }

  function setSearching(on: boolean) {
    searching = on
    if (on) {
      cfg.visible = true
      tab = 'files'
    }
    apply()
    if (on) search.focus()
  }

  function setPinned(on: boolean) {
    body.classList.toggle('pin-outline', on)
    if (on) setView('outline')
    else apply()
  }

  function flash(text: string) {
    msg.textContent = text
    msg.hidden = false
    clearTimeout((flash as unknown as { t: number }).t)
    ;(flash as unknown as { t: number }).t = window.setTimeout(() => (msg.hidden = true), 4000)
  }

  function setListing(l: FolderListing | null) {
    if (!l) return
    filesView.sort = cfg.sort
    filesView.setListing(l)
    apply()
  }

  // ---- folder and documents ----
  async function openFolder(path: string | null) {
    const r = await files.setFolder(path)
    if (!r.ok) {
      flash(r.error ?? t('renderer.sidebar.cannotOpenFolder'))
      return
    }
    root = path
    showRecent = false
    filesView.sort = cfg.sort
    filesView.setListing(r.listing ?? null)
    apply()
    if (r.listing) console.log(`[sidebar] ${r.listing.entries.length} entries: read ${r.listing.ms.toFixed(0)} ms, render ${filesView.lastRenderMs.toFixed(0)} ms`)
  }

  async function openDoc(path: string, at?: { hit: SearchHit; range: [number, number] }): Promise<boolean> {
    if (path !== currentPath) {
      if (editor.dirty()) {
        const a = await files.askUnsaved(currentPath ? baseName(currentPath) : t('files.untitled'))
        if (a === 'cancel') return false
        if (a === 'save') {
          const saved = await api.save(editor.markdown(), false)
          if (!saved) return false
          editor.markSaved()
        }
      }
      let text: string
      try {
        text = await files.openDoc(path)
      } catch {
        flash(t('renderer.sidebar.cannotOpenFile', { name: baseName(path) }))
        return false
      }
      editor.load(text)
      docChanged(path)
    }
    if (at) gotoHit(at.hit, at.range)
    else editor.view.focus()
    return true
  }

  function docChanged(path: string | null) {
    currentPath = path
    filesView.setActive(path)
    outline.refresh()
    // a file outside the open folder brings its own folder
    if (path && (!root || !isInside(path, root))) openFolder(dirName(path))
  }

  /** Cursor to the search hit: the n-th occurrence of the matched text in the document. */
  function gotoHit(hit: SearchHit, range: [number, number]) {
    const needle = hit.text.slice(range[0], range[1])
    const view = editor.view
    if (!needle) return view.focus()
    const src = editor.markdown()
    const lines = src.split('\n')
    const before = lines.slice(0, hit.line - 1).join('\n') + (hit.line > 1 ? '\n' : '') + hit.text.slice(0, range[0])
    let k = 0
    for (let i = before.indexOf(needle); i >= 0; i = before.indexOf(needle, i + 1)) k++
    let target = -1
    view.state.doc.descendants((n, pos) => {
      if (target >= 0) return false
      if (!n.isTextblock) return true
      const t = n.textContent
      for (let i = t.indexOf(needle); i >= 0; i = t.indexOf(needle, i + 1)) {
        if (k-- === 0) {
          target = pos + 1 + i
          break
        }
      }
      return false
    })
    if (target >= 0) {
      const sel = TextSelection.create(view.state.doc, target, target + needle.length)
      view.dispatch(view.state.tr.setSelection(sel))
      const dom = view.domAtPos(target).node
      ;(dom instanceof HTMLElement ? dom : dom.parentElement)?.scrollIntoView({ block: 'center' })
    }
    view.focus()
  }

  // ---- actions ----
  async function runAction(a: FileAction) {
    const r = await files.action(a)
    if (!r.ok) return flash(r.error ?? t('renderer.sidebar.actionFailed'))
    // keep the open document's path in step with renames and moves
    if ((a.kind === 'rename' || a.kind === 'move') && currentPath && r.path && isInside(currentPath, a.path)) {
      const moved = r.path + currentPath.slice(a.path.length)
      files.docMoved(moved)
      currentPath = moved
      filesView.activePath = moved
    }
    setListing(await files.relist())
    if (a.kind === 'newFile' && r.path) {
      await openDoc(r.path)
      filesView.renameSoon(r.path)
    } else if (a.kind === 'newFolder' && r.path) filesView.renameSoon(r.path)
    else if (r.path) filesView.reveal(r.path)
  }

  async function undo() {
    const r = await files.undo()
    if (!r.ok) flash(r.error ?? t('renderer.sidebar.cannotUndo'))
    setListing(await files.relist())
  }

  // ---- sort and filter menu ----
  function sortMenu(e: MouseEvent) {
    const s = cfg.sort
    const by = (key: SortKey, label: string): MenuEntry => ({ label, checked: s.key === key, action: () => setSort({ ...s, key }) })
    const f = cfg.filter
    const items: MenuEntry[] = [
      by('natural', t('renderer.sidebar.sort.natural')),
      by('alpha', t('renderer.sidebar.sort.alpha')),
      by('mtime', t('renderer.sidebar.sort.modified')),
      by('ctime', t('renderer.sidebar.sort.created')),
      'divider',
      { label: t('renderer.sidebar.sort.ascending'), checked: !s.desc, action: () => setSort({ ...s, desc: false }) },
      { label: t('renderer.sidebar.sort.descending'), checked: s.desc, action: () => setSort({ ...s, desc: true }) },
      { label: t('renderer.sidebar.sort.foldersFirst'), checked: s.foldersFirst, action: () => setSort({ ...s, foldersFirst: !s.foldersFirst }) },
      'divider',
      { label: t('renderer.sidebar.filter.hidden'), checked: f.showHidden, action: () => setFilter({ ...f, showHidden: !f.showHidden }) },
      { label: t('renderer.sidebar.filter.allFiles'), checked: f.allFiles, action: () => setFilter({ ...f, allFiles: !f.allFiles }) },
      { label: f.glob ? t('renderer.sidebar.filter.glob', { glob: f.glob }) : t('renderer.sidebar.filter.globNew'), checked: !!f.glob, action: () => editGlob() },
      'divider',
      { label: t('renderer.sidebar.recent'), checked: showRecent, action: () => ((showRecent = !showRecent), apply()) },
      { label: t('renderer.sidebar.openFolder'), action: () => files.openFolderDialog() },
    ]
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
    showMenu(r.left, r.top - 8 - items.length * 26, items, 'sidebar-files-menu')
  }

  function setSort(s: SidebarSettings['sort']) {
    cfg.sort = s
    filesView.sort = s
    apply()
    save()
  }

  async function setFilter(f: SidebarSettings['filter']) {
    cfg.filter = f
    const l = await files.saveSidebar({ filter: f })
    if (l) setListing(l)
  }

  function editGlob() {
    globBar.hidden = false
    globInput.value = cfg.filter.glob
    globInput.focus()
  }
  globInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      globBar.hidden = true
      setFilter({ ...cfg.filter, glob: globInput.value.trim() })
    } else if (e.key === 'Escape') globBar.hidden = true
  })

  // ---- commands ----
  const inSidebar = () => {
    const a = document.activeElement
    return !!a && sidebar.contains(a) && a.tagName !== 'INPUT'
  }

  function handleCommand(cmd: string): boolean {
    if (cmd === 'undo' && inSidebar()) {
      undo()
      return true
    }
    if (cmd === 'toggle') setVisible(!cfg.visible)
    else if (cmd === 'view:outline') setView('outline')
    else if (cmd === 'view:list') setView('list')
    else if (cmd === 'view:tree') setView('tree')
    else if (cmd === 'search') setSearching(true)
    else if (cmd === 'quickOpen') quick.open()
    else if (cmd === 'recent') {
      showRecent = true
      setView(cfg.view === 'outline' ? 'tree' : cfg.view)
      showRecent = true
      apply()
    } else if (cmd.startsWith('folder:')) {
      openFolder(cmd.slice(7))
      setView(cfg.view === 'outline' ? 'tree' : cfg.view)
    } else if (cmd.startsWith('open:')) openDoc(cmd.slice(5))
    else return false
    return true
  }
  files.onCommand((cmd) => handleCommand(cmd))
  files.onChanged((l) => {
    if (l.root === root) setListing(l)
  })
  files.onRecent((r) => recent.set(r))
  api.onOpen((doc) => {
    files.docOpened(doc.path)
    docChanged(doc.path)
  })

  // ---- start ----
  outline.setFlat(cfg.outlineFlat)
  apply()
  files.init().then(async (init) => {
    cfg = init.sidebar
    if (init.outlineOnStart) cfg.visible = true
    tab = init.outlineOnStart || cfg.view === 'outline' ? 'outline' : 'files'
    outline.setFlat(cfg.outlineFlat)
    filesView.sort = cfg.sort
    recent.set(init.recent)
    if (init.folder) await openFolder(init.folder)
    apply()
    await runScript(init.script)
  })

  /** Scripted steps (screenshots): sidebar commands, "type:<text>" into the focused field, "key:<Key>", "wait:<ms>". */
  async function runScript(steps: string[]) {
    const pause = (ms: number) => new Promise((r) => setTimeout(r, ms))
    for (const step of steps) {
      await pause(120)
      const el = document.activeElement as HTMLInputElement | null
      if (step.startsWith('type:') && el && 'value' in el) {
        el.value = step.slice(5)
        el.dispatchEvent(new Event('input', { bubbles: true }))
      } else if (step.startsWith('key:')) el?.dispatchEvent(new KeyboardEvent('keydown', { key: step.slice(4), bubbles: true }))
      else if (step.startsWith('wait:')) await pause(Number(step.slice(5)))
      else handleCommand(step)
    }
  }

  // for scripted checks
  ;(window as unknown as { sidebar?: unknown }).sidebar = { handleCommand, openFolder, openDoc, filesView, outline, quick, search }
  return { handleCommand, openDoc: (p) => openDoc(p) }
}
