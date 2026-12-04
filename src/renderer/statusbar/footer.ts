// Status bar footer.ty-footer: buttons for sidebar, source code, focus and typewriter mode on the
// left, word count on the right with a popover (reading time, lines, words, characters; with a
// selection a second column for it).

import type { Editor } from '../../editor/editor'
import type { Prefs } from '../../prefs/schema'
import { countMarkdown, formatMinutes, readingMinutes, type Counts } from './count'
import { formatNumber, plural, t } from '../../i18n'
import { shortcutText } from '../../platform'

export interface Footer {
  el: HTMLElement
  /** recount soon (document or selection changed) */
  update(): void
  setModes(m: { source: boolean; focus: boolean; typewriter: boolean }): void
  applyPrefs(p: Prefs): void
}

const ICON = {
  sidebar: '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="2" y="3" width="12" height="10" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="M6 3v10" stroke="currentColor" stroke-width="1.3"/></svg>',
  source: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5.5 4.5 2 8l3.5 3.5M10.5 4.5 14 8l-3.5 3.5" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  focus: '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="5.5" fill="none" stroke="currentColor" stroke-width="1.3"/><circle cx="8" cy="8" r="2" fill="currentColor"/></svg>',
  typewriter: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 8h11M8 4.5v7" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/><rect x="2" y="2.5" width="12" height="11" rx="2" fill="none" stroke="currentColor" stroke-width="1.1" opacity=".6"/></svg>',
}

export function initFooter(editor: Editor, actions: { sidebar(): void; source(): void; focus(): void; typewriter(): void }): Footer {
  const el = document.createElement('footer')
  el.className = 'ty-footer stopselect'
  el.innerHTML = `
    <div class="footer-item footer-item-left footer-btn" id="outline-btn-wrapper" title="${t('renderer.footer.sidebar')}">${ICON.sidebar}</div>
    <div class="footer-item footer-item-left footer-btn typora-sourceview-off" id="toggle-sourceview-btn" title="${shortcutText(t('renderer.footer.sourceMode'))}">${ICON.source}<span class="bw-footer-label"></span></div>
    <div class="footer-item footer-item-left footer-btn" id="toggle-focus-mode-btn" title="${t('renderer.footer.focusMode')}">${ICON.focus}</div>
    <div class="footer-item footer-item-left footer-btn" id="toggle-typewriter-mode-btn" title="${t('renderer.footer.typewriterMode')}">${ICON.typewriter}</div>
    <div class="footer-item footer-item-right footer-btn" id="footer-word-count" title="${t('renderer.footer.count')}"><span id="footer-word-count-label"></span><span class="ty-word-count-expand">▴</span></div>
    <ul id="footer-word-count-info" class="dropdown-menu footer-word-count-no-selection" role="dialog" aria-label="${t('renderer.footer.count')}">
      <li><table>
        <thead><tr><th></th><th class="footer-word-count-selection">${t('renderer.footer.selection')}</th><th>${t('renderer.footer.document')}</th></tr></thead>
        <tbody>
          <tr><td>${t('renderer.footer.readingTime')}</td><td class="footer-word-count-selection" data-sel="time"></td><td id="footer-read-time-count-td"></td></tr>
          <tr><td>${t('renderer.footer.lines')}</td><td class="footer-word-count-selection" data-sel="lines"></td><td id="footer-line-count-td"></td></tr>
          <tr><td>${t('renderer.footer.words')}</td><td class="footer-word-count-selection" data-sel="words"></td><td id="footer-word-count-td"></td></tr>
          <tr><td>${t('renderer.footer.chars')}</td><td class="footer-word-count-selection" data-sel="chars"></td><td id="footer-char-count-td"></td></tr>
        </tbody>
      </table></li>
    </ul>`
  document.body.appendChild(el)
  const $ = <T extends HTMLElement>(sel: string) => el.querySelector(sel) as T
  const label = $('#footer-word-count-label')
  const info = $('#footer-word-count-info')
  const sourceBtn = $('#toggle-sourceview-btn')
  let wpm = 0
  let source = false

  $('#outline-btn-wrapper').addEventListener('click', actions.sidebar)
  sourceBtn.addEventListener('click', actions.source)
  $('#toggle-focus-mode-btn').addEventListener('click', actions.focus)
  $('#toggle-typewriter-mode-btn').addEventListener('click', actions.typewriter)
  $('#footer-word-count').addEventListener('click', (e) => {
    e.stopPropagation()
    info.classList.toggle('open')
    $('#footer-word-count').classList.toggle('active', info.classList.contains('open'))
  })
  document.addEventListener('mousedown', (e) => {
    if (!el.contains(e.target as Node)) {
      info.classList.remove('open')
      $('#footer-word-count').classList.remove('active')
    }
  })
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && info.classList.contains('open')) info.classList.remove('open')
  })

  /** Markdown of the current selection (null: none). */
  function selectionMarkdown(): string | null {
    if (source) {
      // source mode: the CodeMirror selection is plain text
      const s = (document.querySelector('#typora-source .CodeMirror') as unknown as { CodeMirror?: { getSelection(): string } })?.CodeMirror?.getSelection()
      return s ? s : null
    }
    const sel = editor.view.state.selection
    if (sel.empty) return null
    // block text keeps the inline Markdown (and heading marks); blocks apart by an empty line
    return editor.view.state.doc.textBetween(sel.from, sel.to, '\n\n')
  }

  function fill(c: Counts, cells: (k: 'time' | 'lines' | 'words' | 'chars') => HTMLElement) {
    cells('time').textContent = formatMinutes(readingMinutes(c.words, wpm))
    cells('lines').textContent = formatNumber(c.lines)
    cells('words').textContent = formatNumber(c.words)
    cells('chars').textContent = formatNumber(c.chars)
  }
  const docCell = { time: '#footer-read-time-count-td', lines: '#footer-line-count-td', words: '#footer-word-count-td', chars: '#footer-char-count-td' }

  let timer: number | null = null
  let lastSrc = ''
  let docCounts: Counts = { words: 0, chars: 0, lines: 0 }
  function recount() {
    timer = null
    const src = editor.markdown()
    if (src !== lastSrc) {
      lastSrc = src
      docCounts = countMarkdown(src)
    }
    fill(docCounts, (k) => $(docCell[k]))
    const selSrc = selectionMarkdown()
    info.classList.toggle('footer-word-count-no-selection', selSrc === null)
    if (selSrc !== null) {
      const s = countMarkdown(selSrc)
      fill(s, (k) => $(`[data-sel="${k}"]`))
      label.textContent = plural('renderer.footer.ofWords', docCounts.words, { sel: formatNumber(s.words) })
    } else label.textContent = plural('renderer.footer.wordCount', docCounts.words)
  }

  return {
    el,
    update() {
      if (timer === null) timer = window.setTimeout(recount, 120)
    },
    setModes(m) {
      source = m.source
      sourceBtn.classList.toggle('typora-sourceview-on', m.source)
      sourceBtn.classList.toggle('typora-sourceview-off', !m.source)
      ;(sourceBtn.querySelector('.bw-footer-label') as HTMLElement).textContent = m.source ? t('renderer.footer.exitSourceMode') : ''
      $('#toggle-focus-mode-btn').classList.toggle('active', m.focus)
      $('#toggle-typewriter-mode-btn').classList.toggle('active', m.typewriter)
    },
    applyPrefs(p) {
      wpm = p.appearance.readingSpeed
      this.update()
    },
  }
}
