import { test, expect } from '@playwright/test'
import { copyFileSync } from 'node:fs'
import { join } from 'node:path'
import { launch, ROOT, type Launched } from './app'

let run: Launched | null = null
test.afterEach(async () => {
  await run?.app.close().catch(() => {})
  run = null
})

/** What lies at the left edge of #write, a few pixels inside, at the height of its first block. */
const leftEdgeHit = (page: Launched['page']) =>
  page.evaluate(() => {
    const write = document.getElementById('write')!
    const r = write.getBoundingClientRect()
    const first = write.firstElementChild!.getBoundingClientRect()
    const hit = document.elementFromPoint(r.left + 4, first.top + first.height / 2)
    return { inWrite: !!hit && (hit === write || write.contains(hit)), left: Math.round(r.left), hit: hit?.id || hit?.tagName }
  })

test('Sidebar: closed it is invisible, open it pushes the content aside', async ({}, info) => {
  const file = join(info.outputPath(), '01-basics.md')
  copyFileSync(join(ROOT, 'test/corpus/01-basics.md'), file)
  run = await launch({ file, config: info.outputPath('config') })
  const { app, page } = run

  // exactly one sidebar, a sibling of the content wrapper
  expect(await page.evaluate(() => document.querySelectorAll('#typora-sidebar').length)).toBe(1)
  expect(await page.evaluate(() => document.querySelector('#typora-sidebar')!.parentElement!.tagName)).toBe('BODY')
  expect(await page.evaluate(() => document.getElementById('write')!.parentElement!.tagName)).toBe('CONTENT')

  await expect(page.locator('#typora-sidebar')).toBeHidden()
  const closed = await leftEdgeHit(page)
  expect(closed.inWrite).toBe(true)
  await page.screenshot({ path: join(ROOT, 'screenshots/sidebar-closed.png') })

  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('sidebar:cmd', 'toggle'))
  await expect(page.locator('#typora-sidebar')).toBeVisible()
  const open = await leftEdgeHit(page)
  expect(open.inWrite).toBe(true)
  const sidebarRight = await page.evaluate(() => Math.round(document.getElementById('typora-sidebar')!.getBoundingClientRect().right))
  expect(open.left).toBeGreaterThanOrEqual(sidebarRight)
  await page.screenshot({ path: join(ROOT, 'screenshots/sidebar-open.png') })

  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('sidebar:cmd', 'toggle'))
  await expect(page.locator('#typora-sidebar')).toBeHidden()
  expect((await leftEdgeHit(page)).inWrite).toBe(true)
})
