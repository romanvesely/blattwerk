// Screenshots of the special blocks with the github theme: whole page of each corpus file,
// plus the table toolbar and an HTML block in edit mode. Run via `npm run shot:blocks` (headless sway).
// The github theme comes from the folder in BLATTWERK_EXTRA_THEMES at runtime only (--theme-dir).
import { _electron } from '@playwright/test'
import { mkdirSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const extra = process.env.BLATTWERK_EXTRA_THEMES
if (!process.env.BLATTWERK_HEADLESS) throw new Error('run through npm run shot:blocks (headless sway) only')
if (!extra) throw new Error('set BLATTWERK_EXTRA_THEMES to a folder that contains the github theme')
const config = join(root, 'test-results/shot-blocks-config')
rmSync(config, { recursive: true, force: true })
mkdirSync(join(root, 'screenshots'), { recursive: true })

/** file, output name, optional text to put the cursor in (else the cursor goes to the end) */
const shots = [
  ['03-tables.md', '03-tables-github'],
  ['03-tables.md', '03-tables-toolbar-github', 'Flieder'],
  ['08-html.md', '08-html-github'],
  ['08-html.md', '08-html-source-github', '<p>Ein <b>'],
  ['09-yaml-toc-footnotes.md', '09-yaml-toc-footnotes-github'],
  ['10-extensions.md', '10-extensions-github'],
]

for (const [file, name, needle] of shots) {
  const app = await _electron.launch({
    args: [join(root, 'out/main/main.cjs'), '--ozone-platform=wayland', `--theme-dir=${extra}`, '--theme=github', join(root, 'test', 'corpus', file)],
    env: { ...process.env, XDG_CONFIG_HOME: config },
    colorScheme: null,
  })
  const page = await app.firstWindow()
  await page.setViewportSize({ width: 1000, height: 900 })
  await page.waitForSelector('html[data-theme]')
  await page.waitForFunction(() => !!window.editor && window.editor.view.state.doc.textContent.length > 20)
  await page.evaluate(async (needle) => {
    const view = window.editor.view
    const Sel = view.state.selection.constructor
    let target = -1
    if (needle) {
      view.state.doc.descendants((n, pos) => {
        if (target >= 0) return false
        if (n.isTextblock) {
          const k = n.textContent.indexOf(needle)
          if (k >= 0) target = pos + 1 + k
          return false
        }
        return true
      })
    }
    view.dispatch(view.state.tr.setSelection(target >= 0 ? Sel.create(view.state.doc, target) : Sel.atEnd(view.state.doc)))
    if (!needle) view.dom.blur()
    ;(document.querySelector('body.bw-unibody > content') ?? window).scrollTo(0, 0)
    await document.fonts.ready
    await Promise.all([...document.images].map((i) => (i.complete ? null : new Promise((r) => (i.onload = i.onerror = r)))))
  }, needle ?? null)
  await page.waitForTimeout(200)
  const out = join(root, 'screenshots', `${name}.png`)
  await page.screenshot({ path: out, fullPage: true })
  console.log(out)
  await app.close()
}
