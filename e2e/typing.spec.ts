// Auto-pair, smart punctuation and the whitespace display with the real keyboard in the app;
// preferences change without a restart.
import { test, expect, type TestInfo } from '@playwright/test'
import { launch, type Launched } from './app'

let run: Launched | null = null
test.afterEach(async () => {
  await run?.page.evaluate(() => window.editor!.markSaved()).catch(() => {})
  await run?.app.close().catch(() => {})
  run = null
})

async function start(info: TestInfo, src = '') {
  run = await launch({ config: info.outputPath('config') })
  const { page } = run
  await page.evaluate((s) => {
    window.editor!.load(s)
    window.editor!.view.focus()
  }, src)
  await page.keyboard.press('Control+End')
  return page
}

const md = (page: Launched['page']) => page.evaluate(() => window.editor!.markdown())
const set = (page: Launched['page'], path: string, value: unknown) => page.evaluate(([p, v]) => window.blattwerk.prefs.set(p as string, v), [path, value] as const)
const clear = (page: Launched['page']) =>
  page.evaluate(() => {
    window.editor!.load('')
    window.editor!.view.focus()
  })

test('Auto-pair: close, overtype, backspace, wrap a selection', async ({}, info) => {
  const page = await start(info)
  await page.keyboard.type('(klammer')
  expect(await md(page)).toBe('(klammer)')
  await page.keyboard.type(') und "zitat" [x]')
  expect(await md(page)).toBe('(klammer) und "zitat" [x]')
  await clear(page)
  await page.keyboard.type('a (')
  expect(await md(page)).toBe('a ()')
  await page.keyboard.press('Backspace')
  expect(await md(page)).toBe('a ')
  await clear(page)
  await page.keyboard.type('wort')
  await page.keyboard.press('Shift+Home')
  await page.keyboard.type('(')
  expect(await md(page)).toBe('(wort)')
  await page.keyboard.type('"')
  expect(await md(page)).toBe('("wort")')
  // off without a restart
  await clear(page)
  await set(page, 'editor.autoPairBrackets', false)
  await page.keyboard.type('(a "b')
  expect(await md(page)).toBe('(a "b')
  await set(page, 'editor.autoPairMarkdown', true)
  await clear(page)
  await page.keyboard.type('**fett** und *k')
  expect(await md(page)).toBe('**fett** und *k*')
})

test('Smart punctuation while typing and only in the display, without a restart', async ({}, info) => {
  const page = await start(info, '---\nlang: de\n---\n\nx')
  await set(page, 'markdown.smartQuotes', 'typing')
  await set(page, 'markdown.smartDashes', 'en-em')
  await page.keyboard.press('Control+End')
  await page.keyboard.press('Backspace')
  await page.keyboard.type('"Zitat" -- und ... ende `"code"`')
  expect(await md(page)).toBe('---\nlang: de\n---\n\n„Zitat“ – und … ende `"code"`')
  await set(page, 'markdown.smartQuotes', 'display')
  await page.evaluate(() => {
    window.editor!.load('"Zitat" -- und ... ende\n\nzweiter')
    window.editor!.view.focus()
  })
  await page.keyboard.press('Control+End')
  // no YAML: the system language decides
  const de = await page.evaluate(() => /^de(?![a-z])/i.test(navigator.language))
  await expect(page.locator('#write p').first().locator('.md-smart')).toHaveText([...(de ? ['„', '“'] : ['“', '”']), '–', '…'])
  expect(await md(page)).toBe('"Zitat" -- und ... ende\n\nzweiter')
})

test('Whitespace like standard Markdown only in the display', async ({}, info) => {
  const page = await start(info, 'a  b\nc\n\nzweiter')
  const ws = () => page.evaluate(() => getComputedStyle(document.querySelector('#write p')!).whiteSpace)
  const first = page.locator('#write p').first()
  // start() pressed Control+End: wait until it arrived, then put the cursor into the first paragraph
  await expect(first).not.toHaveClass(/md-focus/)
  await first.click()
  await expect(first).toHaveClass(/md-focus/)
  expect(await ws()).not.toBe('normal')
  await set(page, 'markdown.whitespaceWriting', 'collapse')
  await expect(page.locator('#write')).toHaveClass(/bw-ws-collapse/)
  // the block with the cursor keeps its spaces while typing; with the cursor in the second paragraph the first collapses
  expect(await ws()).not.toBe('normal')
  await page.keyboard.press('Control+End')
  await expect.poll(ws).toBe('normal')
  expect(await md(page)).toBe('a  b\nc\n\nzweiter')
  expect(await page.evaluate(() => window.editor!.dirty())).toBe(false)
})
