import { test, expect } from '@playwright/test'
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { launch, clickMenu, winTitle, type Launched } from './app'

let run: Launched | null = null
test.afterEach(async () => {
  await run?.app.close().catch(() => {})
  run = null
})

/** Text of the block with the cursor. */
const cursorBlock = (page: Launched['page']) => page.evaluate(() => window.editor!.view.state.selection.$head.parent.textContent)
const lines = (n: number) => Array.from({ length: n }, (_, i) => `Zeile ${i + 1}`).join('\n\n')

test('Ctrl+click on #anchor jumps to the heading, without Ctrl only the cursor moves', async ({}, info) => {
  const dir = info.outputPath('docs')
  mkdirSync(dir, { recursive: true })
  const file = join(dir, 'start.md')
  writeFileSync(file, `[hin](#ziel-hier) und [zwei](#ziel-hier-1)\n\n${lines(60)}\n\n# Ziel hier\n\n${lines(10)}\n\n## Ziel hier\n\nEnde`)
  run = await launch({ file, config: info.outputPath('config') })
  const { page } = run
  const link = page.locator('#write a[href="#ziel-hier"]')

  await link.click()
  expect(await cursorBlock(page)).toContain('[hin]')

  await link.click({ modifiers: ['Control'] })
  await expect.poll(() => cursorBlock(page)).toBe('# Ziel hier')
  await expect(page.locator('#write h1')).toBeInViewport()

  await page.evaluate(() => (document.querySelector('body.bw-unibody > content') ?? window).scrollTo(0, 0))
  await page.locator('#write a[href="#ziel-hier-1"]').click({ modifiers: ['Control'] })
  await expect.poll(() => cursorBlock(page)).toBe('## Ziel hier')
})

test('Ctrl+click on other.md#section opens the file at the heading', async ({}, info) => {
  const dir = info.outputPath('docs')
  mkdirSync(join(dir, 'unter'), { recursive: true })
  const file = join(dir, 'start.md')
  writeFileSync(file, '[weiter](unter/andere#abschnitt-zwei)')
  writeFileSync(join(dir, 'unter', 'andere.md'), `# Anfang\n\n${lines(60)}\n\n## Abschnitt zwei\n\nText`)
  run = await launch({ file, config: info.outputPath('config') })
  const { app, page } = run

  await page.locator('#write a').click({ modifiers: ['Control'] })
  await expect.poll(() => winTitle(app)).toBe('andere.md – blattwerk')
  await expect.poll(() => cursorBlock(page)).toBe('## Abschnitt zwei')
  await expect(page.locator('#write h2')).toBeInViewport()
  expect(await app.evaluate(() => (globalThis as { __bwOpenedExternally?: string[] }).__bwOpenedExternally ?? [])).toEqual([])
})

test('Missing target: create a file or folder, then open it', async ({}, info) => {
  const dir = info.outputPath('docs')
  mkdirSync(dir, { recursive: true })
  const file = join(dir, 'start.md')
  writeFileSync(file, '[neu](notizen/neu.md) [ordner](bilder/) [ohne](frei)')

  process.env.BLATTWERK_LINK_CREATE = 'file'
  run = await launch({ file, config: info.outputPath('config') })
  delete process.env.BLATTWERK_LINK_CREATE
  const { app, page } = run
  // a folder link cannot become a file: nothing happens
  await page.locator('#write a[href="bilder/"]').click({ modifiers: ['Control'] })
  await page.locator('#write a[href="notizen/neu.md"]').click({ modifiers: ['Control'] })
  await expect.poll(() => winTitle(app)).toBe('neu.md – blattwerk')
  expect(readFileSync(join(dir, 'notizen', 'neu.md'), 'utf8')).toBe('')
  expect(existsSync(join(dir, 'bilder'))).toBe(false)
  await run.app.close()

  process.env.BLATTWERK_LINK_CREATE = 'folder'
  run = await launch({ file, config: info.outputPath('config2') })
  delete process.env.BLATTWERK_LINK_CREATE
  await run.page.locator('#write a[href="bilder/"]').click({ modifiers: ['Control'] })
  await expect.poll(() => existsSync(join(dir, 'bilder')) && statSync(join(dir, 'bilder')).isDirectory()).toBe(true)
  await expect.poll(() => run!.app.evaluate(() => (globalThis as { __bwOpenedExternally?: string[] }).__bwOpenedExternally ?? [])).toEqual([join(dir, 'bilder')])
  // without extension: as folder `frei`, not `frei.md`
  await run.page.locator('#write a[href="frei"]').click({ modifiers: ['Control'] })
  await expect.poll(() => existsSync(join(dir, 'frei'))).toBe(true)
  expect(existsSync(join(dir, 'frei.md'))).toBe(false)
})

test('Without an answer nothing is created; the context menu copies the address', async ({}, info) => {
  const dir = info.outputPath('docs')
  mkdirSync(dir, { recursive: true })
  const file = join(dir, 'start.md')
  writeFileSync(file, '[neu](neu.md) [web](https://example.org/a%20b)')
  run = await launch({ file, config: info.outputPath('config') })
  const { app, page } = run
  await page.locator('#write a[href="neu.md"]').click({ modifiers: ['Control'] })
  await page.waitForTimeout(300)
  expect(existsSync(join(dir, 'neu.md'))).toBe(false)
  expect(await winTitle(app)).toBe('start.md – blattwerk')

  await page.locator('#write a[href^="https"]').click({ modifiers: ['Control'] })
  await expect.poll(() => app.evaluate(() => (globalThis as { __bwOpenedExternally?: string[] }).__bwOpenedExternally ?? [])).toEqual(['https://example.org/a%20b'])

  await page.locator('#write a[href^="https"]').click({ button: 'right' })
  await page.locator('#bw-link-menu a[data-key=copy]').dispatchEvent('mousedown')
  await expect.poll(() => app.evaluate(({ clipboard }) => clipboard.readText())).toBe('https://example.org/a b')
})

test('Ctrl+click on a footnote jumps to its definition; read-only: a plain click follows the link', async ({}, info) => {
  const dir = info.outputPath('docs')
  mkdirSync(dir, { recursive: true })
  const file = join(dir, 'start.md')
  writeFileSync(file, `Text[^1] und [hin](#ziel)\n\n${lines(40)}\n\n# Ziel\n\n${lines(40)}\n\n[^1]: The footnote`)
  run = await launch({ file, config: info.outputPath('config') })
  const { app, page } = run
  await page.locator('#write sup.md-footnote').click({ modifiers: ['Control'] })
  await expect.poll(() => cursorBlock(page)).toBe('[^1]: The footnote')

  await page.evaluate(() => (document.querySelector('body.bw-unibody > content') ?? window).scrollTo(0, 0))
  await clickMenu(app, 'view-read-only')
  await expect(page.locator('body')).toHaveClass(/bw-read-only/)
  await page.locator('#write a[href="#ziel"]').click()
  await expect.poll(() => cursorBlock(page)).toBe('# Ziel')
})
