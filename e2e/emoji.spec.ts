// Emoji short codes in the running app: suggestion list after Esc or while typing,
// Enter writes `:smile:`, the emoji shows away from the cursor, the file keeps the short code.
import { test, expect, type TestInfo } from '@playwright/test'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { clickMenu, launch, winTitle, type Launched } from './app'

let run: Launched | null = null
test.afterEach(async () => {
  await run?.page.evaluate(() => window.editor!.markSaved()).catch(() => {})
  await run?.app.close().catch(() => {})
  run = null
})

async function start(info: TestInfo, mode: 'esc' | 'auto') {
  const file = join(info.outputPath(), 'emoji.md')
  writeFileSync(file, 'Absatz')
  run = await launch({ file, config: info.outputPath('config') })
  const { page } = run
  await page.evaluate((m) => window.blattwerk.prefs.set('editor.emojiSuggest', m), mode)
  await page.evaluate(() => {
    const v = window.editor!.view
    v.focus()
    v.dispatch(v.state.tr.setSelection((v.state.selection.constructor as typeof import('prosemirror-state').Selection).atEnd(v.state.doc)))
  })
  return { page, file }
}

const list = (page: Launched['page']) => page.locator('#ty-auto-suggest')

async function finish(page: Launched['page'], file: string) {
  await page.keyboard.type(' hier')
  // cursor away: only the character shows
  await page.click('#write > p >> nth=0')
  const emoji = page.locator('#write span.md-emoji[data-content=smile]')
  await expect(emoji).toBeVisible()
  await expect(emoji).not.toHaveClass(/md-expand/)
  expect(await emoji.evaluate((el) => getComputedStyle(el.querySelector('.md-emoji-span')!, '::before').content)).toBe('"😄"')
  expect(await emoji.locator('.md-meta').evaluate((el) => getComputedStyle(el).display)).toBe('none')
  await clickMenu(run!.app, 'file-save')
  await expect.poll(() => winTitle(run!.app)).not.toContain('•')
  expect(readFileSync(file, 'utf8')).toBe('Absatz\n\nein :smile: hier')
}

test('esc: list only after Esc, Enter takes :smile:', async ({}, info) => {
  const { page, file } = await start(info, 'esc')
  await page.keyboard.press('Enter')
  await page.keyboard.type('ein :sm')
  await expect(list(page)).toBeHidden()
  await page.keyboard.press('Escape')
  await expect(list(page)).toBeVisible()
  await expect(list(page).locator('li.active')).toContainText(':smile:')
  await page.keyboard.press('Enter')
  await expect(list(page)).toBeHidden()
  await finish(page, file)
})

test('auto: list while typing, arrows and Enter', async ({}, info) => {
  const { page, file } = await start(info, 'auto')
  await page.keyboard.press('Enter')
  await page.keyboard.type('ein :sm')
  await expect(list(page)).toBeVisible()
  // the list sits below the colon
  const box = await list(page).boundingBox()
  const colon = await page.evaluate(() => {
    const v = window.editor!.view
    return v.coordsAtPos(v.state.selection.from - 3)
  })
  expect(Math.abs(box!.x - colon.left)).toBeLessThan(2)
  expect(box!.y).toBeGreaterThan(colon.top)
  await page.keyboard.press('ArrowDown')
  await expect(list(page).locator('li').nth(1)).toHaveClass(/active/)
  await page.keyboard.press('ArrowUp')
  await expect(list(page).locator('li.active')).toContainText(':smile:')
  await page.keyboard.press('Enter')
  await expect(list(page)).toBeHidden()
  await finish(page, file)
})
