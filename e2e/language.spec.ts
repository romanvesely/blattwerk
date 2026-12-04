// UI language: English by default, German from the preference general.language.
import { test, expect } from '@playwright/test'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { clickMenu, launch, winTitle, type Launched } from './app'

let run: Launched | null = null
test.afterEach(async () => {
  await run?.app.close()
  run = null
})

function config(dir: string, prefs: object, conf = '') {
  const c = join(dir, 'config')
  mkdirSync(join(c, 'blattwerk'), { recursive: true })
  writeFileSync(join(c, 'blattwerk', 'settings.json'), JSON.stringify({ prefs }))
  if (conf) writeFileSync(join(c, 'blattwerk', 'conf.user.json'), conf)
  return c
}

const menuState = (r: Launched) =>
  r.app.evaluate(({ Menu }) => {
    const m = Menu.getApplicationMenu()!
    const save = m.getMenuItemById('file-save')!
    return { top: m.items.map((i) => i.label), save: save.label, accelerator: save.accelerator }
  })

test('English by default: menu, window title, page language, status bar', async ({}, info) => {
  const file = join(info.outputPath(), 'notes.md')
  mkdirSync(info.outputPath(), { recursive: true })
  writeFileSync(file, 'one two three\n')
  // an old stored 'system' counts as English
  run = await launch({ file, config: config(info.outputPath(), { general: { language: 'system' } }) })
  const m = await menuState(run)
  expect(m.top).toEqual(['&File', '&Edit', '&Paragraph', 'F&ormat', '&Themes', '&View', '&Help'])
  expect(m.save).toBe('Save')
  expect(await winTitle(run.app)).toBe('notes.md – blattwerk')
  expect(await run.page.evaluate(() => document.documentElement.lang)).toBe('en')
  await expect(run.page.locator('#footer-word-count-label')).toHaveText('3 words')
})

test('German from the preference; key bindings still use the English menu path', async ({}, info) => {
  const conf = '{ "keyBinding": { "File>Save": "Ctrl+Alt+S" } }'
  run = await launch({ config: config(info.outputPath(), { general: { language: 'de' } }, conf) })
  const m = await menuState(run)
  expect(m.top).toEqual(['&Datei', '&Bearbeiten', '&Absatz', '&Format', '&Themes', '&Ansicht', '&Hilfe'])
  expect(m.save).toBe('Speichern')
  expect(m.accelerator).toBe('Ctrl+Alt+S')
  expect(await winTitle(run.app)).toBe('Unbenannt – blattwerk')
  expect(await run.page.evaluate(() => [document.documentElement.lang, window.blattwerk.language])).toEqual(['de', 'de'])
  await expect(run.page.locator('#footer-word-count-label')).toHaveText('0 Wörter')
})

test('Language chosen in the preferences is saved and applies after a restart', async ({}, info) => {
  const c = info.outputPath('config')
  const openPrefs = async (r: Launched) => {
    const opened = r.app.waitForEvent('window')
    await r.page.keyboard.press('Control+Comma')
    const prefs = await opened
    await prefs.waitForSelector('body[data-ready]')
    return prefs
  }
  run = await launch({ config: c })
  let prefs = await openPrefs(run)
  await expect(prefs.locator('h1')).toHaveText('Preferences')
  await expect(prefs.locator('.nav-group-item').first()).toHaveText('General')
  const row = prefs.locator('[data-path="general.language"]')
  await expect(row.locator('option')).toHaveText(['English', 'Deutsch'])
  await expect(row.locator('.hint')).toHaveText('Takes effect after a restart.')
  await row.locator('select').selectOption('de')
  await expect.poll(() => JSON.parse(readFileSync(join(c, 'blattwerk', 'settings.json'), 'utf8')).prefs?.general?.language).toBe('de')
  // the running session stays English
  await expect(prefs.locator('h1')).toHaveText('Preferences')
  await run.app.close()

  run = await launch({ config: c })
  prefs = await openPrefs(run)
  await expect(prefs.locator('h1')).toHaveText('Einstellungen')
  await expect(prefs.locator('.nav-group-item').first()).toHaveText('Allgemein')
  await expect(prefs.locator('#prefs-search')).toHaveAttribute('placeholder', 'Einstellung suchen …')
  expect(await prefs.evaluate(() => [document.title, document.documentElement.lang])).toEqual(['Einstellungen – blattwerk', 'de'])
  await expect(prefs.locator('[data-path="general.language"] option')).toHaveText(['English', 'Deutsch'])
  // the export settings window follows too
  const [dlg] = await Promise.all([run.app.waitForEvent('window'), clickMenu(run.app, 'export-settings')])
  await dlg.waitForSelector('#entries li')
  await expect(dlg.locator('#add')).toHaveText('Hinzufügen')
  await expect(dlg.locator('#detail legend')).toHaveText('PDF')
  await expect(dlg.locator('#detail label span').nth(2)).toHaveText('Papier')
})
