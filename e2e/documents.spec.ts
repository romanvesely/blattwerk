// Documents and file commands in the running app.
import { test, expect } from '@playwright/test'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import iconv from 'iconv-lite'
import { launch, clickMenu, winTitle, ROOT, type Launched } from './app'

const SHOTS = join(ROOT, 'screenshots')

let run: Launched | null = null
test.afterEach(async () => {
  // unsaved changes: close without the question
  await run?.app
    .evaluate(({ dialog }) => {
      dialog.showMessageBoxSync = (() => 1) as typeof dialog.showMessageBoxSync
    })
    .catch(() => {})
  await run?.app.close().catch(() => {})
  run = null
})

/** Config folder with preferences and conf.user.json written before the start. */
function config(dir: string, prefs: object = {}, conf = '') {
  const c = join(dir, 'config')
  mkdirSync(join(c, 'blattwerk'), { recursive: true })
  writeFileSync(join(c, 'blattwerk', 'settings.json'), JSON.stringify({ prefs }))
  if (conf) writeFileSync(join(c, 'blattwerk', 'conf.user.json'), conf)
  return c
}

const markdown = (p: Launched['page']) => p.evaluate(() => window.editor!.markdown())
async function toEnd(page: Launched['page']) {
  await page.evaluate(() => window.editor!.view.focus())
  await page.keyboard.press('Control+End')
  await expect.poll(() => page.evaluate(() => window.editor!.view.state.selection.from)).toBeGreaterThan(1)
}

test('Windows-1252: open, save byte for byte; a change keeps the encoding', async ({}, info) => {
  const file = info.outputPath('alt.md')
  const text = '# Grüße\r\n\r\nÄpfel für 5 € – „schön“.\r\n'
  const bytes = iconv.encode(text, 'windows-1252')
  writeFileSync(file, bytes)
  run = await launch({ file, config: config(info.outputPath()) })
  const { app, page } = run
  expect(await markdown(page)).toBe(text)
  await clickMenu(app, 'file-save')
  await expect.poll(() => readFileSync(file).equals(bytes)).toBe(true)
  await toEnd(page)
  await page.keyboard.press('Enter')
  await page.keyboard.type('Öl')
  await clickMenu(app, 'file-save')
  await expect.poll(() => readFileSync(file).length).toBeGreaterThan(bytes.length)
  expect(iconv.decode(readFileSync(file), 'windows-1252')).toBe(text + '\r\nÖl\r\n')
  // the menu shows the encoding
  expect(await app.evaluate(({ Menu }) => Menu.getApplicationMenu()!.getMenuItemById('kodierung-windows-1252')!.checked)).toBe(true)
})

test('Smart Paste: HTML table with heading; Ctrl+Shift+V pastes plain text', async ({}, info) => {
  run = await launch({ config: config(info.outputPath()) })
  const { app, page } = run
  const html = '<h2>Titel</h2><p>Ein <b>fetter</b> Text.</p><table><tr><th>a</th><th>b</th></tr><tr><td>1</td><td>2</td></tr></table>'
  await app.evaluate(({ clipboard, ClipboardItem }, html) => clipboard.write([new ClipboardItem({ 'text/html': html, 'text/plain': 'Titel' })]), html)
  await page.evaluate(() => window.editor!.view.focus())
  await page.keyboard.press('Control+V')
  await expect.poll(() => markdown(page)).toContain('## Titel')
  const m = await markdown(page)
  expect(m).toContain('Ein **fetter** Text.')
  // pasted at the end: no blank line after the table
  expect(m.endsWith('| a    | b    |\n| ---- | ---- |\n| 1    | 2    |')).toBe(true)
  await expect(page.locator('#write h2')).toHaveCount(1)

  // only HTML on the clipboard, Ctrl+Shift+V inserts its source as text
  await page.evaluate(() => {
    window.editor!.load('')
    window.editor!.view.focus()
  })
  await app.evaluate(({ clipboard, ClipboardItem }) => clipboard.write([new ClipboardItem({ 'text/html': '<p>Ein <b>fetter</b> Text</p>' })]))
  await page.keyboard.press('Control+Shift+V')
  await expect.poll(() => markdown(page)).toBe('<p>Ein <b>fetter</b> Text</p>')
})

test('Plain text into an empty document: byte for byte, Ctrl+Z goes back to before the paste', async ({}, info) => {
  run = await launch({ config: config(info.outputPath()) })
  const { app, page } = run
  const text = '# Kopf\n\nText  mit *Stern*\n* eins\n* zwei\n'
  await app.evaluate(({ clipboard }, text) => clipboard.writeText(text), text)
  await page.evaluate(() => window.editor!.view.focus())
  await page.keyboard.press('Control+V')
  await expect.poll(() => markdown(page)).toBe(text)
  await page.keyboard.press('Control+Z')
  await expect.poll(() => markdown(page)).toBe('')
  await page.keyboard.press('Control+Shift+Z')
  await expect.poll(() => markdown(page)).toBe(text)
})

test('Copy: Ctrl+C puts HTML and Markdown on the clipboard, Ctrl+Shift+C only Markdown', async ({}, info) => {
  const file = info.outputPath('kopieren.md')
  const src = '# Kopf\n\nText mit **fett** und [Link](https://example.org).\n\n- eins\n- zwei\n'
  writeFileSync(file, src)
  run = await launch({ file, config: config(info.outputPath()) })
  const { app, page } = run
  const clip = () =>
    app.evaluate(async ({ clipboard }) => {
      const out: Record<string, string> = {}
      for (const it of await clipboard.read()) for (const t of it.types) out[t] = await ((await it.getType(t)) as Blob).text()
      return out
    })
  await page.evaluate(() => window.editor!.view.focus())
  await page.keyboard.press('Control+A')
  await page.keyboard.press('Control+C')
  await expect.poll(async () => (await clip())['text/plain']).toBe(src.trimEnd())
  const c = await clip()
  expect(c['text/html']).toContain('<strong')
  expect(c['text/html']).toContain('<h1')
  await app.evaluate(({ clipboard }) => clipboard.writeText('leer'))
  await page.keyboard.press('Control+Shift+C')
  await expect.poll(async () => (await clip())['text/plain']).toBe(src.trimEnd())
  expect((await clip())['text/html']).toBeUndefined()
})

test('Autosave after the interval', async ({}, info) => {
  const file = info.outputPath('auto.md')
  writeFileSync(file, 'Anfang\n')
  const conf = '{ "autoSaveTimer": 0.02 }\n' // 1,2 Sekunden
  run = await launch({ file, config: config(info.outputPath(), { general: { autoSave: true } }, conf) })
  const { app, page } = run
  await toEnd(page)
  await page.keyboard.type(' plus')
  await expect.poll(() => winTitle(app)).toContain('•')
  await expect.poll(() => readFileSync(file, 'utf8'), { timeout: 8000 }).toBe('Anfang plus\n')
  await expect.poll(() => winTitle(app)).not.toContain('•')
})

test('Draft survives a forced quit; restore from the preferences', async ({}, info) => {
  const cfg = config(info.outputPath())
  const dir = join(cfg, 'blattwerk', 'drafts')
  run = await launch({ config: cfg })
  await run.page.evaluate(() => window.editor!.view.focus())
  await run.page.keyboard.type('Nicht gespeicherter Gedanke')
  await expect.poll(() => (existsSync(dir) ? readdirSync(dir) : []).length).toBe(1)
  await expect.poll(() => readFileSync(join(dir, readdirSync(dir)[0]), 'utf8')).toBe('Nicht gespeicherter Gedanke')
  run.app.process().kill('SIGKILL')
  run = null
  const files = readdirSync(dir)
  expect(files).toHaveLength(1)
  expect(files[0]).toMatch(/^\d{4}-\d\d-\d\d_\d\d-\d\d-\d\d-Untitled\.md$/)

  // next start: the preferences list the draft, "Open" brings it back as unsaved changes
  run = await launch({ config: cfg })
  const { app, page } = run
  const opened = app.waitForEvent('window')
  await page.keyboard.press('Control+Comma')
  const prefs = await opened
  await prefs.waitForSelector('body[data-ready]')
  await prefs.click('button[data-action="drafts.open"]')
  await expect(prefs.locator('.bw-draft')).toHaveCount(1)
  await expect(prefs.locator('.bw-draft .preview')).toHaveText('Nicht gespeicherter Gedanke')
  mkdirSync(SHOTS, { recursive: true })
  await prefs.screenshot({ path: join(SHOTS, 'drafts-dialog.png') })
  const win = app.waitForEvent('window')
  await prefs.click('.bw-draft button.primary')
  const restored = await win
  await restored.waitForFunction(() => window.editor?.markdown() === 'Nicht gespeicherter Gedanke')
  await expect(prefs.locator('.bw-draft')).toHaveCount(0)
  await expect.poll(() => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map((w) => w.getTitle()))).toContainEqual(expect.stringContaining('•'))
})

test('Spelling: suggestion in the context menu, learn, language in the status bar', async ({}, info) => {
  const file = info.outputPath('text.md')
  writeFileSync(file, '# Rechtschreibung\n\nDas ist ein Fehlr im Text, `Fehlr` im Code bleibt.\n\n```\nFehlr\n```\n')
  run = await launch({ file, config: config(info.outputPath(), { editor: { spellCheck: true, spellLanguage: 'de-DE' } }) })
  const { page } = run
  await expect(page.locator('#write .bw-spell-error')).toHaveCount(1)
  await expect(page.locator('#footer-spell')).toHaveText('DE')
  const err = page.locator('#write .bw-spell-error')
  await err.click({ button: 'right' })
  const menu = page.locator('.bw-spell-menu')
  await expect(menu).toBeVisible()
  await expect(menu.locator('.bw-spell-suggestion').first()).toBeVisible()
  const suggestions = await menu.locator('.bw-spell-suggestion').allTextContents()
  expect(suggestions).toContain('Fehler')
  mkdirSync(SHOTS, { recursive: true })
  await page.screenshot({ path: join(SHOTS, 'spelling-context-menu.png') })
  await menu.locator('.bw-spell-suggestion', { hasText: /^Fehler$/ }).click()
  await expect.poll(() => markdown(page)).toContain('Das ist ein Fehler im Text, `Fehlr` im Code bleibt.')
  await expect(page.locator('#write .bw-spell-error')).toHaveCount(0)

  // learn a word, then unlearn it
  await toEnd(page)
  await page.keyboard.press('Enter')
  await page.keyboard.type('Blattwerkerei ist toll.')
  await expect(page.locator('#write .bw-spell-error')).toHaveText('Blattwerkerei')
  await page.locator('#write .bw-spell-error').click({ button: 'right' })
  await page.locator('.bw-spell-learn').click()
  await expect(page.locator('#write .bw-spell-error')).toHaveCount(0)
  expect(readFileSync(join(info.outputPath('config'), 'blattwerk', 'dictionary.txt'), 'utf8')).toContain('Blattwerkerei')
  await page.locator('#write p', { hasText: 'Blattwerkerei' }).click({ button: 'right', position: { x: 12, y: 8 } })
  await page.locator('.bw-spell-unlearn').click()
  await expect(page.locator('#write .bw-spell-error')).toHaveText('Blattwerkerei')

  // English: the German sentence is full of errors, the status bar shows EN
  await page.locator('#footer-spell').click()
  await page.locator('#footer-spell-menu li', { hasText: 'English' }).click()
  await expect(page.locator('#footer-spell')).toHaveText('EN')
  await expect.poll(() => page.locator('#write .bw-spell-error').count()).toBeGreaterThan(3)

  // clear typos are corrected after the space
  await page.evaluate(() => window.blattwerk.prefs.set('editor.autoCorrect', true))
  await toEnd(page)
  await page.keyboard.type(' Hello wrold again')
  await expect.poll(() => markdown(page)).toContain('Hello world again')
  await page.evaluate(() => window.editor!.markSaved())
})

test('Command line: a missing file is created on save, --new opens an empty window', async ({}, info) => {
  const file = info.outputPath('neu', 'notiz.md')
  mkdirSync(info.outputPath('neu'), { recursive: true })
  run = await launch({ file, config: config(info.outputPath()), args: ['--new'] })
  const { app } = run
  await expect.poll(() => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(2)
  const titles = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map((w) => w.getTitle()))
  expect(titles.sort()).toEqual(['Untitled – blattwerk', 'notiz.md – blattwerk'])
  // which window comes first is up to the start order: take the one with the file
  const winTitleOf = async (w: Launched['page']) => (await app.browserWindow(w)).evaluate((b) => b.getTitle())
  const page = (await Promise.all(app.windows().map(async (w) => ((await winTitleOf(w)).startsWith('notiz.md') ? w : null)))).find((w) => w)!
  await page.waitForFunction(() => !!window.editor)
  expect(existsSync(file)).toBe(false)
  await page.evaluate(() => window.editor!.view.focus())
  await page.keyboard.type('Hallo')
  await page.keyboard.press('Control+S')
  await expect.poll(() => (existsSync(file) ? readFileSync(file, 'utf8') : null)).toBe('Hallo')
  await expect(page.locator('.bw-toast')).toHaveText('Saved')

  // a second start with the same config hands its file to the running one
  const other = info.outputPath('neu', 'zweite.md')
  writeFileSync(other, 'Zweite')
  const electron = (await import('electron')).default as unknown as string
  const second = spawnSync(electron, ['--ozone-platform=wayland', join(ROOT, 'out/main/main.cjs'), other], {
    env: { ...process.env, XDG_CONFIG_HOME: info.outputPath('config') },
    timeout: 20_000,
  })
  expect(second.status).toBe(0)
  await expect
    .poll(() => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map((w) => w.getTitle())))
    .toContainEqual('zweite.md – blattwerk')
})

test('Change on disk: reloaded without own changes; Ctrl+Shift+T reopens the closed file', async ({}, info) => {
  const file = info.outputPath('aussen.md')
  writeFileSync(file, 'Erste Fassung\n')
  run = await launch({ file, config: config(info.outputPath()) })
  const { app, page } = run
  await page.waitForTimeout(300) // watcher ready
  writeFileSync(file, 'Zweite Fassung\n')
  await expect.poll(() => markdown(page), { timeout: 8000 }).toBe('Zweite Fassung\n')
  expect(await winTitle(app)).not.toContain('•')

  // with unsaved changes: asked first ("Reload" = 0)
  await app.evaluate(({ dialog }) => {
    const g = globalThis as unknown as { __asked: string[] }
    g.__asked = []
    dialog.showMessageBox = (async (_w: unknown, o: { message: string }) => {
      g.__asked.push(o.message)
      return { response: 0, checkboxChecked: false }
    }) as unknown as typeof dialog.showMessageBox
  })
  await toEnd(page)
  await page.keyboard.type(' eigene')
  await expect.poll(() => winTitle(app)).toContain('•')
  writeFileSync(file, 'Dritte Fassung\n')
  await expect.poll(() => markdown(page), { timeout: 8000 }).toBe('Dritte Fassung\n')
  expect(await app.evaluate(() => (globalThis as unknown as { __asked: string[] }).__asked)).toEqual(['“aussen.md” was changed outside of blattwerk.'])
  expect(await winTitle(app)).not.toContain('•')

  // close it in a second window and bring it back
  await page.evaluate(() => window.editor!.view.focus())
  await page.keyboard.press('Control+Shift+N')
  await expect.poll(() => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(2)
  await app.evaluate(({ BrowserWindow }, f) => BrowserWindow.getAllWindows().find((w) => w.getTitle().includes('aussen'))!.close(), file)
  await expect.poll(() => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(1)
  await clickMenu(app, 'file-reopen-closed')
  await expect.poll(() => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getTitle())).toContain('aussen.md')
})

test('Rename, duplicate, CRLF line endings', async ({}, info) => {
  const file = info.outputPath('alt.md')
  writeFileSync(file, 'a\nb\n')
  run = await launch({ file, config: config(info.outputPath()) })
  const { app, page } = run
  await clickMenu(app, 'file-rename')
  const input = page.locator('.bw-doc-modal input')
  await input.fill('neu.md')
  await input.press('Enter')
  await expect.poll(() => existsSync(info.outputPath('neu.md'))).toBe(true)
  expect(existsSync(file)).toBe(false)
  await expect.poll(() => winTitle(app)).toContain('neu.md')

  await clickMenu(app, 'line-ending-crlf')
  await expect.poll(() => winTitle(app)).toContain('•')
  await clickMenu(app, 'file-save')
  await expect.poll(() => readFileSync(info.outputPath('neu.md'), 'utf8')).toBe('a\r\nb\r\n')

  await clickMenu(app, 'file-duplicate')
  // the copy is not written atomically: wait for its content, not only for the file
  const copy = info.outputPath('neu copy.md')
  await expect.poll(() => (existsSync(copy) ? readFileSync(copy, 'utf8') : null)).toBe('a\r\nb\r\n')
})
