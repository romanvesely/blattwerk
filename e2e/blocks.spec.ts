// Special blocks with the mouse in the app: table toolbar and context menu, TOC jump,
// HTML block opened by a click, insert dialog.
import { test, expect, type TestInfo } from '@playwright/test'
import { launch, type Launched } from './app'

let run: Launched | null = null
test.afterEach(async () => {
  await run?.page.evaluate(() => window.editor!.markSaved()).catch(() => {}) // no save question on close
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

test('Table: toolbar, alignment, size, context menu', async ({}, info) => {
  const page = await start(info, 'vor\n\n| a | b |\n|---|---|\n| 1 | 2 |\n')
  await expect(page.locator('.ty-table-edit')).toHaveCount(0)
  await page.locator('td').nth(1).click()
  await expect(page.locator('figure > .ty-table-edit .md-align-gp[data-col="1"]')).toBeVisible()
  await page.locator('.ty-table-edit .md-align-right').click()
  expect(await md(page)).toBe('vor\n\n| a | b |\n|---|--:|\n| 1 | 2 |\n')
  await expect(page.locator('td').nth(1)).toHaveCSS('text-align', 'right')
  // size: three rows (header included), three columns
  await page.locator('.ty-table-edit .md-table-resize').click()
  await page.locator('.md-table-resize-grid span[data-r="3"][data-c="3"]').click()
  expect(await md(page)).toBe('vor\n\n| a    | b    |      |\n| ---- | ---: | ---- |\n| 1    | 2    |      |\n|      |      |      |\n')
  // context menu on a cell
  await page.locator('td').first().click({ button: 'right' })
  await page.locator('.md-table-context-menu li', { hasText: 'Delete Row' }).click()
  expect(await md(page)).toBe('vor\n\n| a    | b    |      |\n| ---- | ---: | ---- |\n|      |      |      |\n')
  await page.locator('.ty-table-edit .md-table-delete').click()
  expect(await md(page)).toBe('vor\n\n\n') // an empty paragraph takes its place
})

test('Insert table with Ctrl+T: Enter and the button confirm', async ({}, info) => {
  const page = await start(info, '')
  await page.keyboard.press('Control+t')
  await expect(page.locator('#table-insert-dialog')).toBeVisible()
  // the dialog focuses the first field right after opening; typing before that could land in the wrong field
  await expect(page.locator('#table-insert-cols')).toBeFocused()
  await page.locator('#table-insert-cols').fill('2')
  await page.locator('#table-insert-rows').fill('3')
  await page.keyboard.press('Enter')
  await expect(page.locator('#table-insert-dialog')).toBeHidden()
  await page.keyboard.type('y')
  expect(await md(page)).toBe('| y    |      |\n| ---- | ---- |\n|      |      |\n|      |      |\n\n')
  await page.evaluate(() => {
    window.editor!.load('')
    window.editor!.view.focus()
  })
  await page.keyboard.press('Control+t')
  await expect(page.locator('#table-insert-cols')).toBeFocused()
  await page.locator('#table-insert-cols').fill('2')
  await page.locator('#table-insert-rows').fill('2')
  await page.locator('#table-insert-dialog .btn-primary').click()
  await page.keyboard.type('x')
  expect(await md(page)).toBe('| x    |      |\n| ---- | ---- |\n|      |      |\n\n')
})

test('Table of contents jumps, HTML block opens on click', async ({}, info) => {
  const page = await start(info, '[toc]\n\n<div style="color: red">rot</div>\n\n# Eins\n\ntext\n')
  await page.locator('.md-toc-item').first().click()
  expect(await page.evaluate(() => window.editor!.view.state.selection.$from.parent.textContent)).toBe('# Eins')
  const block = page.locator('.md-htmlblock')
  await expect(block.locator('.md-htmlblock-container div')).toHaveText('rot')
  await block.locator('.md-htmlblock-container').click()
  await expect(block).toHaveClass(/md-rawblock-on-edit/)
  await page.keyboard.type('!')
  expect(await md(page)).toBe('[toc]\n\n<div style="color: red">rot</div>!\n\n# Eins\n\ntext\n')
  await page.locator('p', { hasText: 'text' }).click()
  await expect(block).not.toHaveClass(/md-rawblock-on-edit/)
})
