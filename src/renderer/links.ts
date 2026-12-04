// Following links in the editor window: Ctrl+click (in read-only mode a plain click) on a link
// opens it, on a footnote reference jumps to its definition. `#anker` jumps in the document,
// markdown files open in this window, anything else goes through the main process
// (main/files/link-open.ts). Right click on a link: open it or copy its address.

import { TextSelection } from 'prosemirror-state'
import type { Editor } from '../editor/editor'
import type { BlattwerkApi } from '../preload/preload'
import { jumpToAnchor, linkAt, linkText } from '../editor/links'
import { jumpToDef, liveRefs } from '../editor/nodes/footnote'
import { yamlRootUrl } from './image-path'
import { showMenu } from './sidebar/dom'
import { t as tr } from '../i18n'

export function initLinks(editor: Editor, api: BlattwerkApi, sidebar: { openDoc(path: string): Promise<boolean> }) {
  const view = () => editor.view

  /** Link address or footnote label under a mouse event inside the editor. */
  function targetAt(e: MouseEvent): { href: string } | { footnote: string } | null {
    const el = e.target as HTMLElement | null
    const v = view()
    if (!el || !v.dom.contains(el)) return null
    const sup = el.closest<HTMLElement>('sup.md-footnote[data-ref]')
    if (sup) return { footnote: sup.dataset.ref! }
    const at = v.posAtCoords({ left: e.clientX, top: e.clientY })
    if (!at) return null
    const link = linkAt(v.state, at.pos, liveRefs(v.state.doc, editor.session.refs))
    return link ? { href: link.href } : null
  }

  async function follow(href: string) {
    if (href.startsWith('#')) {
      jumpToAnchor(view(), href.slice(1))
      return
    }
    const r = await api.openLink(href, yamlRootUrl(editor.markdown()))
    if (r.kind === 'anchor') jumpToAnchor(view(), r.anchor)
    else if (r.kind === 'doc' && (await sidebar.openDoc(r.path)) && r.anchor) jumpToAnchor(view(), r.anchor)
  }

  function footnote(label: string) {
    const v = view()
    const pos = jumpToDef(v.state, label)
    if (pos === null) return
    v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, pos)).scrollIntoView())
    v.focus()
  }

  window.addEventListener(
    'mousedown',
    (e) => {
      const readOnly = document.body.classList.contains('bw-read-only')
      if (e.button !== 0 || !(e.ctrlKey || e.metaKey || readOnly)) return
      const t = targetAt(e)
      if (!t) return
      e.preventDefault()
      e.stopPropagation()
      if ('footnote' in t) footnote(t.footnote)
      else follow(t.href)
    },
    true,
  )

  window.addEventListener('contextmenu', (e) => {
    if (e.defaultPrevented) return // own menu of a table, code block or diagram
    const t = targetAt(e)
    if (!t || !('href' in t)) return
    e.preventDefault()
    showMenu(e.clientX, e.clientY, [
      { label: tr('renderer.links.open'), key: 'open', action: () => follow(t.href) },
      { label: tr('renderer.links.copy'), key: 'copy', action: () => api.files.copyPath(linkText(t.href)) },
    ], 'bw-link-menu')
  })

  return { follow }
}
