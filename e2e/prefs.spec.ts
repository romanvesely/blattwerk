// Editor and Markdown preferences take effect in the running app without a restart.
import { test, expect, type TestInfo } from '@playwright/test'
import { launch, type Launched } from './app'

let run: Launched | null = null
test.afterEach(async () => {
  await run?.page.evaluate(() => window.editor!.markSaved()).catch(() => {})
  await run?.app.close().catch(() => {})
  run = null
})

async function start(info: TestInfo, src: string) {
  run = await launch({ config: info.outputPath('config') })
  const { page } = run
  await page.evaluate((s) => {
    window.editor!.load(s)
    window.editor!.view.focus()
  }, src)
  return page
}

const md = (page: Launched['page']) => page.evaluate(() => window.editor!.markdown())
const set = (page: Launched['page'], path: string, value: unknown) => page.evaluate(([p, v]) => window.blattwerk.prefs.set(p as string, v), [path, value] as const)

test('Line numbers, wrapping and alerts switch without a restart', async ({}, info) => {
  const src = '```js\nlet a = 1\n```\n\n> [!NOTE]\n> Text\n'
  const page = await start(info, src)
  const pre = page.locator('pre.md-fences')
  await expect(pre.locator('.CodeMirror')).toHaveCount(1)
  await expect(pre.locator('.CodeMirror-linenumber')).toHaveCount(0)
  await expect(page.locator('div.md-alert.md-alert-note')).toHaveCount(1)
  await set(page, 'editor.codeLineNumbers', true)
  await expect(pre).toHaveClass(/md-fences-with-lineno/)
  await expect(pre.locator('.CodeMirror-code .CodeMirror-linenumber', { hasText: '1' })).toBeVisible()
  expect(await page.evaluate(() => (document.querySelector('pre.md-fences .CodeMirror') as unknown as { CodeMirror: { getOption(k: string): unknown } }).CodeMirror.getOption('lineWrapping'))).toBe(true)
  await set(page, 'editor.codeWrap', false)
  await expect.poll(() => page.evaluate(() => (document.querySelector('pre.md-fences .CodeMirror') as unknown as { CodeMirror: { getOption(k: string): unknown } }).CodeMirror.getOption('lineWrapping'))).toBe(false)
  await set(page, 'markdown.alerts', false)
  await expect(page.locator('.md-alert')).toHaveCount(0)
  await expect(page.locator('#write > blockquote')).toHaveCount(1)
  expect(await md(page)).toBe(src)
  expect(await page.evaluate(() => window.editor!.dirty())).toBe(false)
})

test('physics and equation numbers: the formula is typeset again', async ({}, info) => {
  const page = await start(info, '$$\n\\Re z\n$$\n\n$$\nE = mc^2\n$$\n')
  const blocks = page.locator('.md-math-block')
  const svg = (i: number) => blocks.nth(i).locator('mjx-container').innerHTML()
  // \Re is the letter ℜ, with physics an operator "Re"
  await expect.poll(() => svg(0)).toContain('data-c="211C"')
  await set(page, 'markdown.physics', true)
  await expect.poll(() => svg(0)).not.toContain('data-c="211C"')
  expect(await svg(0)).toContain('data-c="52"')
  await expect(blocks.first().locator('.md-rawblock-error')).toHaveText('')
  expect(await svg(1)).not.toContain('mlabeledtr')
  await set(page, 'markdown.mathNumbering', 'all')
  await expect.poll(() => svg(1)).toContain('mlabeledtr')
  await set(page, 'markdown.physics', false)
  await expect.poll(() => svg(0)).toContain('data-c="211C"')
})

test('Default language and fence when typing and via Ctrl+Shift+K', async ({}, info) => {
  const page = await start(info, '')
  await set(page, 'editor.defaultCodeLanguage', 'python')
  await set(page, 'markdown.fence', '~~~')
  await page.keyboard.type('```')
  await page.keyboard.press('Enter')
  expect((await md(page)).split('\n')[0]).toBe('```python')
  await page.evaluate(() => window.editor!.load(''))
  await page.evaluate(() => window.editor!.view.focus())
  await page.keyboard.press('Control+Shift+K')
  expect((await md(page)).split('\n')[0]).toBe('~~~python')
})

test('Strict mode switches without a restart: #Title becomes a heading and a paragraph again', async ({}, info) => {
  const src = '#Titel ohne Leerzeichen\n\nText\n'
  const page = await start(info, src)
  await expect(page.locator('#write > p')).toHaveCount(2)
  await set(page, 'markdown.strict', false)
  await expect(page.locator('#write > h1')).toHaveText('#Titel ohne Leerzeichen')
  await expect(page.locator('#write > p')).toHaveCount(1)
  await set(page, 'markdown.strict', true)
  await expect(page.locator('#write > h1')).toHaveCount(0)
  expect(await md(page)).toBe(src)
  expect(await page.evaluate(() => window.editor!.dirty())).toBe(false)
})

test('Ctrl+X without selection: off does nothing, on cuts the whole line', async ({}, info) => {
  const page = await start(info, '')
  const { app } = run!
  await page.keyboard.type('eins')
  await page.keyboard.press('Enter')
  await page.keyboard.type('zwei')
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('Control+x')
  expect(await md(page)).toBe('eins\n\nzwei')
  await set(page, 'editor.copyWholeLine', true)
  await page.evaluate(() => window.editor!.view.focus())
  await app.evaluate(({ clipboard }) => clipboard.writeText('vorher'))
  await page.keyboard.press('Control+c')
  await expect.poll(() => app.evaluate(({ clipboard }) => clipboard.readText())).toBe('zwei')
  await page.keyboard.press('Control+x')
  await expect.poll(() => md(page)).toBe('eins')
  expect(await app.evaluate(({ clipboard }) => clipboard.readText())).toBe('zwei')
})
