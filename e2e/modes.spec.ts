import { test, expect } from '@playwright/test'
import { copyFileSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { launch, clickMenu, ROOT, type Launched } from './app'

let run: Launched | null = null
test.afterEach(async () => {
  await run?.app.close().catch(() => {})
  run = null
})

function corpus(name: string, dir: string) {
  const file = join(dir, name)
  copyFileSync(join(ROOT, 'test', 'corpus', name), file)
  return file
}

/** Puts the editor cursor `delta` characters after the start of `needle`. */
async function cursorTo(page: Launched['page'], needle: string, delta: number) {
  return page.evaluate(
    ([needle, delta]) => {
      const view = window.editor!.view
      let target = -1
      view.state.doc.descendants((n, pos) => {
        if (target >= 0) return false
        if (n.isTextblock && n.textContent.includes(needle as string)) target = pos + 1 + n.textContent.indexOf(needle as string) + (delta as number)
        return target < 0
      })
      const Sel = view.state.selection.constructor as unknown as { near(r: unknown): unknown }
      view.dispatch(view.state.tr.setSelection(Sel.near(view.state.doc.resolve(target)) as never))
      view.focus()
      return target
    },
    [needle, delta] as const,
  )
}

const cmCursor = (page: Launched['page']) =>
  page.evaluate(() => (document.querySelector('#typora-source .CodeMirror') as unknown as { CodeMirror: { getCursor(): { line: number; ch: number } } }).CodeMirror.getCursor())

test('Ctrl+/ there and back keeps the cursor', async ({}, info) => {
  const file = corpus('01-basics.md', info.outputPath())
  const src = readFileSync(file, 'utf8')
  run = await launch({ file, config: info.outputPath('config') })
  const { page } = run
  const pos = await cursorTo(page, 'Gleicher Absatz', 8)

  await page.keyboard.press('Control+Slash')
  await expect(page.locator('body')).toHaveClass(/typora-sourceview-on/)
  await expect(page.locator('#typora-source .CodeMirror.cm-s-typora-default')).toBeVisible()
  await expect(page.locator('#write')).toBeHidden()
  // same character in the source
  const line = src.split('\n').findIndex((l) => l.startsWith('Gleicher Absatz'))
  expect(await cmCursor(page)).toMatchObject({ line, ch: 8 })

  await page.keyboard.press('Control+Slash')
  await expect(page.locator('body')).not.toHaveClass(/typora-sourceview-on/)
  expect(await page.evaluate(() => window.editor!.view.state.selection.head)).toBe(pos)

  // a move in the source carries over; unchanged text stays byte-identical
  await page.keyboard.press('Control+Slash')
  const quoteLine = src.split('\n').indexOf('> Zweiter Absatz im Zitat.')
  await page.evaluate((l) => {
    const cm = (document.querySelector('#typora-source .CodeMirror') as unknown as { CodeMirror: { setCursor(l: number, c: number): void } }).CodeMirror
    cm.setCursor(l, 5) // after "> Zwe"
  }, quoteLine)
  await page.keyboard.press('Control+Slash')
  const after = await page.evaluate(() => {
    const s = window.editor!.view.state
    const $h = s.selection.$head
    return { text: $h.parent.textContent, off: $h.parentOffset, md: window.editor!.markdown(), dirty: window.editor!.dirty() }
  })
  expect(after.text).toBe('Zweiter Absatz im Zitat.')
  expect(after.off).toBe(3)
  expect(after.md).toBe(src)
  expect(after.dirty).toBe(false)
})

test('Editing in source code mode reloads the editor, other blocks stay byte for byte', async ({}, info) => {
  const file = corpus('01-basics.md', info.outputPath())
  const src = readFileSync(file, 'utf8')
  run = await launch({ file, config: info.outputPath('config') })
  const { page } = run
  await clickMenu(run.app, 'view-source')
  await expect(page.locator('body')).toHaveClass(/typora-sourceview-on/)
  await page.evaluate(() => {
    const cm = (document.querySelector('#typora-source .CodeMirror') as unknown as { CodeMirror: { replaceRange(t: string, p: { line: number; ch: number }): void } }).CodeMirror
    cm.replaceRange(' Neu.', { line: 4, ch: 15 }) // after "Zweiter Absatz."
  })
  await clickMenu(run.app, 'view-source')
  const md = await page.evaluate(() => window.editor!.markdown())
  expect(md).toBe(src.replace('Zweiter Absatz.\n', 'Zweiter Absatz. Neu.\n'))
  expect(await page.evaluate(() => window.editor!.dirty())).toBe(true)
  expect(await page.locator('#write p', { hasText: 'Neu.' }).count()).toBe(1)
  await page.evaluate(() => window.editor!.markSaved()) // no save question on close
})

test('F8 sets on-focus-mode, F9 typewriter mode', async ({}, info) => {
  const file = corpus('01-basics.md', info.outputPath())
  run = await launch({ file, config: info.outputPath('config') })
  const { page } = run
  await page.evaluate(() => window.editor!.view.focus())
  await page.keyboard.press('F8')
  await expect(page.locator('body')).toHaveClass(/on-focus-mode/)
  await expect(page.locator('#md-notification')).toBeVisible()
  await page.keyboard.press('F9')
  await expect(page.locator('body')).toHaveClass(/ty-on-typewriter-mode/)
  await page.keyboard.press('F8')
  await expect(page.locator('body')).not.toHaveClass(/on-focus-mode/)
  // menu checkbox follows
  const checked = await run.app.evaluate(({ Menu }) => Menu.getApplicationMenu()!.getMenuItemById('view-typewriter')!.checked)
  expect(checked).toBe(true)
})

test('Status bar counts words, popover with the selection', async ({}, info) => {
  const file = corpus('01-basics.md', info.outputPath())
  run = await launch({ file, config: info.outputPath('config') })
  const { page } = run
  await expect(page.locator('footer.ty-footer')).toBeVisible()
  await expect(page.locator('#footer-word-count-label')).toHaveText('76 words')
  await page.click('#footer-word-count')
  await expect(page.locator('#footer-word-count-info')).toBeVisible()
  await expect(page.locator('#footer-word-count-td')).toHaveText('76')
  await expect(page.locator('#footer-word-count-info')).toHaveClass(/footer-word-count-no-selection/)
  // select the second paragraph (2 words)
  await page.evaluate(() => {
    const view = window.editor!.view
    let from = -1
    view.state.doc.descendants((n, pos) => {
      if (from < 0 && n.isTextblock && n.textContent.startsWith('Zweiter Absatz.')) from = pos + 1
      return from < 0
    })
    view.focus()
    const T = view.state.selection.constructor as unknown as { create(d: unknown, a: number, b: number): unknown }
    view.dispatch(view.state.tr.setSelection(T.create(view.state.doc, from, from + 15) as never))
  })
  await expect(page.locator('#footer-word-count-label')).toHaveText('2 of 76 words')
  await expect(page.locator('[data-sel="words"]')).toHaveText('2')
})

test('A setting changed in the window lands in the file and applies at once', async ({}, info) => {
  const config = info.outputPath('config')
  run = await launch({ config })
  const { app, page } = run
  await expect(page.locator('body')).toHaveClass(/show-footer/)
  const opened = app.waitForEvent('window')
  await page.keyboard.press('Control+Comma')
  const prefs = await opened
  await prefs.waitForSelector('body[data-ready]')
  await prefs.click('.nav-group-item[data-area="appearance"]')
  await prefs.click('[data-path="appearance.statusBar"] input')
  await expect.poll(() => JSON.parse(readFileSync(join(config, 'blattwerk', 'settings.json'), 'utf8')).prefs?.appearance?.statusBar).toBe(false)
  await expect(page.locator('body')).not.toHaveClass(/show-footer/)
  // a select in another area
  await prefs.click('.nav-group-item[data-area="markdown"]')
  await prefs.selectOption('[data-path="markdown.bullet"] select', '*')
  await expect.poll(() => JSON.parse(readFileSync(join(config, 'blattwerk', 'settings.json'), 'utf8')).prefs?.markdown?.bullet).toBe('*')
  expect(await page.evaluate(() => window.blattwerk.prefs.current().markdown.bullet)).toBe('*')
})

test('keyBinding from conf.user.json changes the menu shortcut', async ({}, info) => {
  const config = info.outputPath('config')
  mkdirSync(join(config, 'blattwerk'), { recursive: true })
  writeFileSync(
    join(config, 'blattwerk', 'conf.user.json'),
    '// Test\n{\n  "keyBinding": { "Focus Mode": "Ctrl+Alt+F", "File>Save": "Ctrl+Alt+S", },\n  "autoHideMenuBar": true,\n}\n',
  )
  // the menu bar only exists in the classic window style
  writeFileSync(join(config, 'blattwerk', 'settings.json'), JSON.stringify({ prefs: { appearance: { windowStyle: 'classic' } } }))
  run = await launch({ config })
  const { app, page } = run
  const acc = await app.evaluate(({ Menu }) => {
    const m = Menu.getApplicationMenu()!
    return [m.getMenuItemById('view-focus')!.accelerator, m.getMenuItemById('file-save')!.accelerator]
  })
  expect(acc).toEqual(['Ctrl+Alt+F', 'Ctrl+Alt+S'])
  await page.evaluate(() => window.editor!.view.focus())
  await page.keyboard.press('Control+Alt+F')
  await expect(page.locator('body')).toHaveClass(/on-focus-mode/)
  expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isMenuBarAutoHide())).toBe(true)
})
