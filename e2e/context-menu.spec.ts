import { test, expect, type Locator } from '@playwright/test'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { launch, type Launched } from './app'

let run: Launched | null = null
test.afterEach(async () => {
  await run?.app.close().catch(() => {})
  run = null
})

/** Entries of a menu that draw a horizontal line (border), divider rows excluded. */
const linedEntries = (menu: Locator) =>
  menu.evaluate((ul) =>
    [...ul.querySelectorAll('li:not(.divider), li:not(.divider) *')].filter((el) => {
      const s = getComputedStyle(el)
      return parseFloat(s.borderTopWidth) > 0 || parseFloat(s.borderBottomWidth) > 0
    }).length,
  )

test('Context menus: separators only between groups (own theme)', async ({}, info) => {
  const dir = info.outputPath('docs')
  mkdirSync(dir, { recursive: true })
  const file = join(dir, 'menue.md')
  writeFileSync(file, '[web](https://example.org)\n\n| a | b |\n| - | - |\n| 1 | 2 |\n')
  run = await launch({ file, config: info.outputPath('config') })
  const { page } = run

  await page.locator('#write a[href^="https"]').click({ button: 'right' })
  const link = page.locator('#bw-link-menu')
  await expect(link).toBeVisible()
  expect(await linedEntries(link)).toBe(0)
  await page.keyboard.press('Escape')

  await page.locator('#write td').first().click({ button: 'right' })
  const table = page.locator('.md-table-context-menu')
  await expect(table).toBeVisible()
  expect(await table.locator('li.divider').count()).toBe(2)
  expect(await linedEntries(table)).toBe(0)
})
