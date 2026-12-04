// Screenshots of corpus files in several themes. Run via `npm run screenshots` (headless sway).
// Third-party themes come from the folder in BLATTWERK_EXTRA_THEMES at runtime only (--theme-dir);
// without it only the built-in themes are shot.
import { _electron } from '@playwright/test'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const extra = process.env.BLATTWERK_EXTRA_THEMES
// files and variants: `npm run screenshots -- 04-code.md github blattwerk-light [bottom]`
const argv = process.argv.slice(2)
const files = argv.filter((a) => a.endsWith('.md'))
if (!files.length) files.push('01-basics.md', '02-lists.md')
const only = argv.filter((a) => !a.endsWith('.md') && a !== 'bottom' && a !== 'extensions')
const variants = [
  { name: 'github', args: ['--theme=github'] },
  { name: 'night', args: ['--theme=night'] },
  { name: 'newsprint', args: ['--theme=newsprint'] },
  { name: 'blattwerk-light', args: ['--color-mode=light'] },
  { name: 'blattwerk-dark', args: ['--color-mode=dark'] },
]
if (!process.env.BLATTWERK_HEADLESS) throw new Error('run through npm run screenshots (headless sway) only')
const config = join(root, 'test-results/screenshot-config')
rmSync(config, { recursive: true, force: true })
mkdirSync(join(root, 'screenshots'), { recursive: true })
// `extensions`: ^superscript^, ~subscript~ and ==highlight== switched on (off in the defaults)
if (argv.includes('extensions')) {
  mkdirSync(join(config, 'blattwerk'), { recursive: true })
  const markdown = { superscript: true, subscript: true, highlight: true }
  writeFileSync(join(config, 'blattwerk', 'settings.json'), JSON.stringify({ prefs: { markdown } }))
}

for (const file of files) {
  for (const v of variants) {
    if (only.length && !only.includes(v.name)) continue
    if (v.args[0].startsWith('--theme=') && !extra) continue
    const app = await _electron.launch({
      args: [join(root, 'out/main/main.cjs'), '--ozone-platform=wayland', ...(extra ? [`--theme-dir=${extra}`] : []), ...v.args, join(root, 'test', 'corpus', file)],
      env: { ...process.env, XDG_CONFIG_HOME: config },
      colorScheme: null,
    })
    const page = await app.firstWindow()
    await page.waitForSelector('html[data-theme]')
    // cursor to the end, so the visible part shows the rendered view
    await page.evaluate(async () => {
      const view = window.editor.view
      const Sel = view.state.selection.constructor
      view.dispatch(view.state.tr.setSelection(Sel.atEnd(view.state.doc)))
      view.dom.blur()
      ;(document.querySelector('body.bw-unibody > content') ?? window).scrollTo(0, 0)
      await document.fonts.ready
      await Promise.all([...document.images].map((i) => (i.complete ? null : new Promise((r) => (i.onload = i.onerror = r)))))
      // formulas and diagrams render asynchronously
      const busy = () =>
        document.querySelector('.md-math-wait') ||
        [...document.querySelectorAll('.md-math-container, .md-diagram-panel-preview')].some((el) => !el.querySelector('svg, mjx-container') && !el.parentElement?.querySelector('.md-diagram-panel-error:not(:empty), .md-rawblock-error:not(:empty)'))
      for (let i = 0; i < 100 && busy(); i++) await new Promise((r) => setTimeout(r, 100))
    })
    await page.waitForTimeout(150)
    const out = join(root, 'screenshots', `${file.replace(/\.md$/, '')}-${v.name}.png`)
    await page.screenshot({ path: out })
    console.log(out)
    // `bottom`: a second picture scrolled to the end of the document
    if (argv.includes('bottom')) {
      await page.evaluate(() => {
        const s = document.querySelector('body.bw-unibody > content') ?? document.scrollingElement
        s.scrollTo(0, s.scrollHeight)
      })
      await page.waitForTimeout(150)
      const low = out.replace(/\.png$/, '-bottom.png')
      await page.screenshot({ path: low })
      console.log(low)
    }
    await app.close()
  }
}
