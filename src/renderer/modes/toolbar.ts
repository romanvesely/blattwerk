// Floating toolbar (View → Toolbar): a plain row of format buttons above the text.
// Uses the editor's own commands, nothing of its own.

import type { Command } from 'prosemirror-state'
import type { Editor } from '../../editor/editor'
import { insertLink, setHeading, toggleInline } from '../../editor/commands'
import { toggleList, toggleQuote } from '../../editor/blocks'
import { schema } from '../../editor/schema'
import { t } from '../../i18n'
import { shortcutText } from '../../platform'

interface Button {
  label: string
  title: () => string
  cmd: (e: Editor) => Command
  style?: string
}

const BUTTONS: (Button | '|')[] = [
  { label: 'B', title: () => t('renderer.toolbar.bold'), cmd: (e) => toggleInline('strong', e.session), style: 'font-weight:700' },
  { label: 'I', title: () => t('renderer.toolbar.italic'), cmd: (e) => toggleInline('em', e.session), style: 'font-style:italic' },
  { label: 'S', title: () => t('renderer.toolbar.strike'), cmd: (e) => toggleInline('strike', e.session), style: 'text-decoration:line-through' },
  { label: '</>', title: () => t('renderer.toolbar.code'), cmd: (e) => toggleInline('code', e.session), style: 'font-family:var(--monospace)' },
  { label: 'Link', title: () => t('renderer.toolbar.link'), cmd: () => insertLink },
  '|',
  { label: 'H1', title: () => t('renderer.toolbar.heading', { n: 1 }), cmd: (e) => setHeading(1, e.session.style) },
  { label: 'H2', title: () => t('renderer.toolbar.heading', { n: 2 }), cmd: (e) => setHeading(2, e.session.style) },
  { label: 'H3', title: () => t('renderer.toolbar.heading', { n: 3 }), cmd: (e) => setHeading(3, e.session.style) },
  { label: '¶', title: () => t('renderer.toolbar.paragraph'), cmd: (e) => setHeading(0, e.session.style) },
  '|',
  { label: '❝', title: () => t('renderer.toolbar.quote'), cmd: () => toggleQuote },
  { label: '•', title: () => t('renderer.toolbar.bulletList'), cmd: (e) => toggleList(schema.nodes.bullet_list, e.session.style) },
  { label: '1.', title: () => t('renderer.toolbar.orderedList'), cmd: (e) => toggleList(schema.nodes.ordered_list, e.session.style) },
]

export function initToolbar(editor: Editor): { show(on: boolean): void } {
  const bar = document.createElement('div')
  bar.className = 'ty-editor-toolbar stopselect'
  bar.setAttribute('role', 'toolbar')
  bar.setAttribute('aria-label', t('renderer.toolbar.label'))
  bar.hidden = true
  for (const b of BUTTONS) {
    if (b === '|') {
      bar.appendChild(Object.assign(document.createElement('span'), { className: 'ty-toolbar-sep' }))
      continue
    }
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.className = 'ty-toolbar-btn'
    btn.textContent = b.label
    btn.title = shortcutText(b.title())
    if (b.style) btn.setAttribute('style', b.style)
    // keep the editor's selection: act on mousedown and do not take focus
    btn.addEventListener('mousedown', (e) => {
      e.preventDefault()
      b.cmd(editor)(editor.view.state, editor.view.dispatch, editor.view)
      editor.view.focus()
    })
    bar.appendChild(btn)
  }
  document.body.appendChild(bar)
  return {
    show(on) {
      bar.hidden = !on
      document.body.classList.toggle('bw-toolbar-on', on)
    },
  }
}
