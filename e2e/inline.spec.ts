// Inline extensions in the running app: settings without restart, inline HTML typed with the real keyboard.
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

test('Superscript, subscript, highlight and auto links switch without a restart', async ({}, info) => {
  const src = 'x^2^ H~2~O ==m== www.example.org\n\nende'
  const page = await start(info, src)
  await page.keyboard.press('Control+End')
  await expect(page.locator('#write span.md-link > a.md-url')).toHaveText('www.example.org')
  await expect(page.locator('#write sup')).toHaveCount(0)
  await set(page, 'markdown.superscript', true)
  await set(page, 'markdown.subscript', true)
  await set(page, 'markdown.highlight', true)
  await expect(page.locator('#write .md-pair-s > sup')).toHaveText('2')
  await expect(page.locator('#write .md-pair-s > sub')).toHaveText('2')
  await expect(page.locator('#write .md-pair-s > mark')).toHaveText('m')
  await expect(page.locator('#write .md-pair-s > .md-meta.md-hidden').first()).toBeHidden()
  await set(page, 'markdown.autoLinks', false)
  await expect(page.locator('#write a.md-url')).toHaveCount(0)
  expect(await md(page)).toBe(src)
  expect(await page.evaluate(() => window.editor!.dirty())).toBe(false)
})

test('Inline HTML: a typed tag is closed and shown live', async ({}, info) => {
  const page = await start(info, '')
  await page.keyboard.type('Taste <kbd>Strg')
  expect(await md(page)).toBe('Taste <kbd>Strg</kbd>')
  await page.keyboard.press('End')
  await page.keyboard.type(' und &amp; mehr')
  await page.keyboard.press('Enter')
  await page.keyboard.type('weiter')
  const kbd = page.locator('#write span.md-html-inline > kbd')
  await expect(kbd).toHaveText('Strg')
  await expect(page.locator('#write .md-html-inline > .md-meta.md-raw-inline').first()).toBeHidden()
  const ent = page.locator('#write span.md-entity')
  await expect(ent).toHaveAttribute('data-entity', '&')
  expect(await ent.evaluate((e) => getComputedStyle(e, '::before').content)).toBe('"&"')
  expect(await md(page)).toBe('Taste <kbd>Strg</kbd> und &amp; mehr\n\nweiter')
})
