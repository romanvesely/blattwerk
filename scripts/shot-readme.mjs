// Images for the README and the website (docs/images): the demo documents in docs/demo in the own
// themes, a 1280×800 window at double pixel density, plus the typing animation and the social preview.
// Run via `npm run shot:readme` (headless sway); `npm run shot:readme -- hero sidebar` makes only some.
import { _electron } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
if (!process.env.BLATTWERK_HEADLESS) throw new Error('run through npm run shot:readme (headless sway) only')
const only = process.argv.slice(2)
const want = (name) => !only.length || only.includes(name)

const work = join(root, 'test-results/shot-readme')
rmSync(work, { recursive: true, force: true })
mkdirSync(work, { recursive: true })
const out = join(root, 'docs/images')
mkdirSync(out, { recursive: true })
// a neutral folder name, so that no real path shows up in the sidebar or the dialogs
const notes = join(work, 'notes')
cpSync(join(root, 'docs/demo/notes'), notes, { recursive: true })
const main = join(notes, 'greenhouse-sensor.md')

// the headless sway of scripts/headless.sh: its IPC socket lies in the private runtime folder
const run = process.env.XDG_RUNTIME_DIR
const sock = join(run, readdirSync(run).find((f) => f.startsWith('sway-ipc.')))
const sway = (...cmd) => execFileSync('swaymsg', ['-s', sock, ...cmd], { encoding: 'utf8' })
/** Window size in logical pixels; `scale` 2 gives double pixel density. */
const output = (width, height, scale = 2) => sway(`output * resolution ${width * scale}x${height * scale} scale ${scale}`)

// a slightly smaller font than the theme's, so that the main document fits one window height
const compact = { appearance: { fontSize: 14 } }

let config = 0
async function start({ mode = 'light', file = main, prefs = {} } = {}) {
  const dir = join(work, `config-${++config}`)
  mkdirSync(join(dir, 'blattwerk'), { recursive: true })
  writeFileSync(join(dir, 'blattwerk', 'settings.json'), JSON.stringify({ prefs }))
  const app = await _electron.launch({
    args: [join(root, 'out/main/main.cjs'), '--ozone-platform=wayland', `--color-mode=${mode}`, ...(file ? [file] : [])],
    env: { ...process.env, XDG_CONFIG_HOME: dir },
    colorScheme: null,
    cwd: notes,
  })
  const page = await app.firstWindow()
  await page.waitForSelector('html[data-theme]')
  await page.waitForFunction(() => !!window.editor)
  await page.evaluate(() => document.fonts.ready)
  return { app, page }
}

/** Waits until formulas and diagrams are rendered. */
const settled = (page) =>
  page.evaluate(async () => {
    const busy = () =>
      document.querySelector('.md-math-wait') ||
      [...document.querySelectorAll('.md-math-container, .md-diagram-panel-preview')].some((el) => !el.querySelector('svg, mjx-container'))
    for (let i = 0; i < 100 && busy(); i++) await new Promise((r) => setTimeout(r, 100))
  })

/** Cursor in plain text of the first paragraph (nothing expanded), the first heading near the top. */
const rest = (page, top = 16) =>
  page.evaluate((top) => {
    const view = window.editor.view
    let t = -1
    view.state.doc.descendants((n, pos) => {
      if (t < 0 && n.type.name === 'paragraph') t = pos + 1 + Math.max(0, n.textContent.indexOf(' minutes'))
      return t < 0
    })
    view.dispatch(view.state.tr.setSelection(view.state.selection.constructor.near(view.state.doc.resolve(Math.max(t, 1)))))
    view.dom.blur()
    const scroller = document.querySelector('body.bw-unibody > content') ?? document.scrollingElement
    scroller.scrollTo(0, 0)
    const h = document.querySelector('#write > :first-child')
    if (h) scroller.scrollTo(0, Math.max(0, h.getBoundingClientRect().top - scroller.getBoundingClientRect().top - top))
  }, top)

/** Cursor into the block containing `needle`. */
const cursorTo = (page, needle, delta = 0) =>
  page.evaluate(([needle, delta]) => {
    const view = window.editor.view
    let t = -1
    view.state.doc.descendants((n, pos) => {
      if (t < 0 && n.isTextblock && n.textContent.includes(needle)) t = pos + 1 + n.textContent.indexOf(needle) + delta
      return t < 0
    })
    view.focus()
    view.dispatch(view.state.tr.setSelection(view.state.selection.constructor.near(view.state.doc.resolve(t))))
  }, [needle, delta])

const shot = async (page, name) => {
  await page.waitForTimeout(300)
  const p = join(out, name)
  await page.screenshot({ path: p, animations: 'disabled', caret: 'hide' })
  console.log(p)
  return p
}

output(1280, 800)

if (want('hero')) {
  for (const mode of ['light', 'dark']) {
    const { app, page } = await start({ mode, prefs: compact })
    await page.keyboard.press('Control+Shift+1')
    await page.waitForSelector('#typora-sidebar:not([hidden])')
    await settled(page)
    await rest(page)
    await shot(page, `hero-${mode}.png`)
    await app.close()
  }
}

if (want('sidebar')) {
  const { app, page } = await start({ file: join(notes, 'bed-layout.md'), prefs: compact })
  await page.keyboard.press('Control+Shift+3')
  await page.waitForSelector('#typora-sidebar:not([hidden])')
  await page.getByText('journal', { exact: true }).click()
  // the tree's selection back on the open file; the mouse leaves the tree, so no hover colour shows
  await page.locator('#file-library-tree').getByText('bed-layout.md', { exact: true }).click()
  await page.mouse.move(900, 700)
  await page.evaluate(() => Promise.all([...document.images].map((i) => (i.complete ? null : new Promise((r) => (i.onload = i.onerror = r))))))
  await rest(page)
  await shot(page, 'sidebar.png')
  await app.close()
}

if (want('focus')) {
  const { app, page } = await start({ prefs: compact })
  await settled(page)
  await rest(page)
  await cursorTo(page, 'ten minutes', 4)
  await page.keyboard.press('F8')
  await page.waitForSelector('body.on-focus-mode', { state: 'attached' })
  await page.locator('#md-notification .btn').click({ timeout: 2000 }).catch(() => {})
  await shot(page, 'focus-mode.png')
  await app.close()
}

if (want('source')) {
  const { app, page } = await start({ prefs: compact })
  await settled(page)
  await rest(page)
  await page.keyboard.press('Control+Slash')
  await page.waitForSelector('body.typora-sourceview-on', { state: 'attached' })
  await shot(page, 'source-mode.png')
  await app.close()
}

if (want('preferences')) {
  output(1024, 640)
  const { app, page } = await start()
  const opened = app.waitForEvent('window')
  await page.keyboard.press('Control+Comma')
  const prefs = await opened
  await prefs.waitForSelector('body[data-ready]')
  sway('fullscreen enable')
  await prefs.waitForTimeout(300)
  await prefs.click('.nav-group-item[data-area="appearance"]')
  await shot(prefs, 'preferences.png')
  await app.close()
  output(1280, 800)
}

if (want('export')) {
  // the export settings floating over the document window, composed with a drop shadow
  const { app, page } = await start({ prefs: compact })
  await settled(page)
  await rest(page)
  const back = join(work, 'export-back.png')
  await page.screenshot({ path: back, caret: 'hide' })
  const opened = app.waitForEvent('window')
  await app.evaluate(({ Menu }) => Menu.getApplicationMenu().getMenuItemById('export-settings').click())
  const dlg = await opened
  await dlg.waitForLoadState()
  await dlg.waitForTimeout(500)
  sway('[title="Export Settings"] floating enable, resize set 860 560')
  await dlg.waitForTimeout(500)
  const front = join(work, 'export-front.png')
  await dlg.screenshot({ path: front })
  await app.close()
  const [w, h] = execFileSync('magick', ['identify', '-format', '%w %h', front], { encoding: 'utf8' }).split(' ').map(Number)
  const magick = (...a) => execFileSync('magick', a)
  const mask = join(work, 'export-mask.png')
  magick('-size', `${w}x${h}`, 'xc:none', '-fill', 'white', '-draw', `roundrectangle 0,0 ${w - 1},${h - 1} 20,20`, mask)
  const card = join(work, 'export-card.png')
  magick(front, '-alpha', 'set', mask, '-compose', 'DstIn', '-composite', '-compose', 'over',
    '(', '+clone', '-background', '#3a3344', '-shadow', '40x36+0+16', ')', '+swap', '-background', 'none', '-layers', 'merge', '+repage', card)
  magick(back, card, '-gravity', 'southeast', '-geometry', '+90+76', '-compose', 'over', '-composite', '-strip', join(out, 'export.png'))
  console.log(join(out, 'export.png'))
}

if (want('gif')) {
  // typing into an empty file: one frame per key with its display time, joined by ffmpeg
  output(900, 460, 1)
  const file = join(notes, 'watering.md')
  writeFileSync(file, '')
  const { app, page } = await start({ file, prefs: { appearance: { fontSize: 18 } } })
  // a steady caret instead of a blinking one
  await page.addStyleTag({ content: '* { caret-animation: manual !important; }' })
  await page.evaluate(() => window.editor.view.focus())
  const frames = join(work, 'gif')
  mkdirSync(frames, { recursive: true })
  const list = []
  const frame = async (ms) => {
    const p = join(frames, `${String(list.length).padStart(4, '0')}.png`)
    await page.screenshot({ path: p, caret: 'initial' })
    list.push([p, ms])
  }
  const type = async (text, ms = 40) => {
    for (const ch of text) {
      await page.keyboard.type(ch)
      await page.waitForTimeout(15)
      await frame(ch === ' ' ? ms + 20 : ms)
    }
  }
  const key = async (k, ms = 300) => {
    await page.keyboard.press(k)
    await page.waitForTimeout(40)
    await frame(ms)
  }
  await frame(500)
  await type('# Watering plan')
  await key('Enter', 350)
  await type('The seedlings need water **every morning** before nine.')
  await key('Enter', 350)
  await type('- Tomatoes')
  await key('Enter', 120)
  await type('Basil')
  await key('Enter', 120)
  await type('Peppers')
  await key('Enter', 120)
  await key('Enter', 300)
  await type('| Bed | Water |')
  await key('Enter', 400)
  await type('North')
  await key('Tab', 120)
  await type('daily')
  await page.waitForTimeout(100)
  await frame(700)
  // back into the sentence: the markers of the bold text open up again
  await page.evaluate(() => {
    const view = window.editor.view
    let t = -1
    view.state.doc.descendants((n, pos) => {
      if (t < 0 && n.isTextblock && n.textContent.includes(' before nine')) t = pos + 1 + n.textContent.indexOf(' before nine') + 1
      return t < 0
    })
    view.dispatch(view.state.tr.setSelection(view.state.selection.constructor.near(view.state.doc.resolve(t))))
  })
  await page.waitForTimeout(40)
  await frame(300)
  for (let i = 0; i < 6; i++) await key('ArrowLeft', i < 5 ? 110 : 1100)
  // out of the bold text again: the sentence is formatted as before
  await key('End', 1500)
  await app.evaluate(({ app }) => app.exit(0))
  output(1280, 800)

  const concat = join(frames, 'list.txt')
  writeFileSync(concat, list.map(([p, ms]) => `file '${p}'\nduration ${ms / 1000}\n`).join('') + `file '${list.at(-1)[0]}'\n`)
  const total = list.reduce((s, [, ms]) => s + ms, 0)
  console.log(`${list.length} frames, ${(total / 1000).toFixed(1)} s`)
  const gif = join(out, 'demo.gif')
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', concat,
    '-vf', 'split[a][b];[a]palettegen=max_colors=128:stats_mode=full[p];[b][p]paletteuse=dither=none:diff_mode=rectangle',
    '-fps_mode', 'vfr', gif])
  console.log(gif, Math.round(statSync(gif).size / 1024) + ' kB')
}

if (want('social')) {
  // 1280×640: icon, name and one sentence on the icon's gradient, next to a small window with its right edge
  output(720, 590)
  const win = await start({ prefs: compact })
  await settled(win.page)
  await rest(win.page)
  const crop = join(work, 'social-window.png')
  await win.page.screenshot({ path: crop, caret: 'hide' })
  await win.app.close()
  const data = (p, type) => `data:${type};base64,${readFileSync(p).toString('base64')}`
  output(1280, 640, 1)
  const { app, page } = await start({ file: null })
  await page.setContent(`<!doctype html><meta charset="utf-8"><style>
    html, body { margin: 0; width: 1280px; height: 640px; overflow: hidden; }
    body { background: linear-gradient(135deg, #f3bfdd 0%, #d9b8ea 55%, #a98ddc 100%);
      font-family: "Adwaita Sans", "Inter", "Noto Sans", sans-serif; color: #3a2d52; position: relative; }
    .text { position: absolute; left: 72px; top: 0; bottom: 0; width: 430px; display: flex; flex-direction: column; justify-content: center; }
    .icon { width: 132px; height: 132px; margin: 0 0 18px -16px; filter: drop-shadow(0 8px 18px rgba(94, 68, 134, .25)); }
    h1 { margin: 0; font-size: 76px; font-weight: 800; letter-spacing: -0.02em; color: #4a3270; }
    p { margin: 16px 0 0; font-size: 27px; line-height: 1.38; color: #4f3f66; }
    .shot { position: absolute; left: 548px; top: 50px; width: 660px; border-radius: 12px;
      box-shadow: 0 24px 60px rgba(58, 45, 82, .30), 0 0 0 1px rgba(255, 255, 255, .5); }
  </style>
  <div class="text"><img class="icon" src="${data(join(root, 'build/icon.svg'), 'image/svg+xml')}">
  <h1>blattwerk</h1><p>A WYSIWYG Markdown editor. You write in a formatted document, the file stays plain Markdown.</p></div>
  <img class="shot" src="${data(crop, 'image/png')}">`)
  await page.evaluate(() => Promise.all([document.fonts.ready, ...[...document.images].map((i) => i.decode())]))
  await shot(page, 'social-preview.png')
  await app.close()
  output(1280, 800)
}
