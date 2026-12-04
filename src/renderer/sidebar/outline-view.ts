// Outline tab: headings of the open document, live, with filter, flat or collapsible, current section marked.

import { TextSelection } from 'prosemirror-state'
import type { Editor } from '../../editor/editor'
import { h } from './dom'
import { buildTree, collectHeadings, currentIndex, filterTree, type Heading, type OutlineNode } from './outline'
import { headingRange } from '../../editor/decorations'
import { t as tr } from '../../i18n'

export class OutlineView {
  readonly el: HTMLElement
  private list: HTMLElement
  private filter: HTMLInputElement
  private headings: Heading[] = []
  private collapsed = new Set<string>()
  private current = -1
  private rows: HTMLElement[] = []
  flat = false

  constructor(private editor: Editor) {
    this.filter = h('input', { id: 'outline-filter-input', class: 'form-control', type: 'search', placeholder: tr('renderer.outline.filter') })
    this.list = h('div', { class: 'outline-list', role: 'list', 'data-after-content': tr('renderer.outline.none') })
    this.el = h('div', { id: 'outline-content', class: 'outline-content sidebar-content-content' }, h('div', { class: 'outline-filter' }, this.filter), this.list)
    this.filter.addEventListener('input', () => this.render())
    this.filter.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        this.filter.value = ''
        this.render()
      }
    })
    // live: any change in the writing area may change headings
    let t: number | undefined
    new MutationObserver(() => {
      clearTimeout(t)
      t = window.setTimeout(() => this.refresh(), 120)
    }).observe(editor.view.dom, { childList: true, subtree: true, characterData: true })
    let raf = 0
    const track = () => {
      cancelAnimationFrame(raf)
      raf = requestAnimationFrame(() => this.markCurrent())
    }
    addEventListener('scroll', track, true)
    document.addEventListener('selectionchange', track)
    this.refresh()
  }

  refresh() {
    const next = collectHeadings(this.editor.view.state.doc)
    if (JSON.stringify(next) === JSON.stringify(this.headings)) return
    this.headings = next
    this.render()
  }

  setFlat(flat: boolean) {
    this.flat = flat
    this.render()
  }

  collapseAll(collapse: boolean) {
    this.collapsed.clear()
    if (collapse) for (const x of this.headings) this.collapsed.add(this.key(x))
    this.render()
  }

  focusFilter() {
    this.filter.focus()
    this.filter.select()
  }

  private key(x: Heading) {
    return x.level + ':' + x.text
  }

  render() {
    const q = this.filter.value
    this.rows = []
    this.list.replaceChildren()
    if (this.flat) {
      const ul = h('ul', { class: 'outline-children' })
      this.headings.forEach((x, i) => {
        if (q && !x.text.toLowerCase().includes(q.trim().toLowerCase())) return
        ul.append(this.item({ ...x, children: [] }, i, x.level - 1))
      })
      this.list.append(ul)
    } else {
      const tree = filterTree(buildTree(this.headings), q)
      this.list.append(this.branch(tree, 0, !!q.trim()))
    }
    this.list.classList.toggle('outline-empty', !this.rows.length)
    this.current = -2
    this.markCurrent()
  }

  private branch(nodes: OutlineNode[], depth: number, forceOpen: boolean): HTMLElement {
    const ul = h('ul', { class: 'outline-children' })
    for (const n of nodes) {
      const i = this.headings.findIndex((x) => x.pos === n.pos)
      const li = this.item(n, i, depth)
      if (n.children.length) {
        const open = forceOpen || !this.collapsed.has(this.key(n))
        li.classList.toggle('outline-item-open', open)
        if (open) li.append(this.branch(n.children, depth + 1, forceOpen))
      }
      ul.append(li)
    }
    return ul
  }

  private item(n: OutlineNode, index: number, depth: number): HTMLElement {
    const hasKids = !this.flat && n.children.length > 0
    const exp = h('span', { class: 'outline-expander' })
    const row = h('div', { class: 'outline-item', 'data-index': index, style: `padding-left:${depth * 14 + 6}px` }, exp, h('span', { class: 'outline-label' }, n.text || tr('renderer.outline.empty')))
    const li = h('li', { class: `outline-item-wrapper outline-h${n.level}${hasKids ? '' : ' outline-item-single'}` }, row)
    exp.addEventListener('mousedown', (e) => {
      if (!hasKids) return
      e.preventDefault()
      e.stopPropagation()
      const k = this.key(n)
      if (this.collapsed.has(k)) this.collapsed.delete(k)
      else this.collapsed.add(k)
      this.render()
    })
    row.addEventListener('click', () => this.jump(index))
    this.rows[index] = row
    return li
  }

  /** Put the cursor at the start of the heading text and scroll it to the top. */
  jump(index: number) {
    const x = this.headings[index]
    if (!x) return
    const view = this.editor.view
    const node = view.state.doc.nodeAt(x.pos)
    if (!node) return
    const markup = node.attrs.setext ? 0 : headingRange(node.textContent)?.open[1] ?? 0
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, x.pos + 1 + markup)))
    view.focus()
    ;(view.nodeDOM(x.pos) as HTMLElement | null)?.scrollIntoView({ block: 'start' })
    this.markCurrent()
  }

  private markCurrent() {
    const view = this.editor.view
    const tops = this.headings.map((x) => {
      const dom = view.nodeDOM(x.pos) as HTMLElement | null
      return dom?.getBoundingClientRect?.().top ?? Infinity
    })
    const cur = currentIndex(tops, 80)
    if (cur === this.current) return
    this.rows[this.current]?.classList.remove('active')
    this.current = cur
    const row = this.rows[cur]
    if (!row) return
    row.classList.add('active')
    const r = row.getBoundingClientRect()
    const box = this.el.getBoundingClientRect()
    if (r.top < box.top || r.bottom > box.bottom) row.scrollIntoView({ block: 'nearest' })
  }
}
