import { test, expect } from '@playwright/test'
import { copyFileSync, cpSync, mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { launch, clickMenu, winTitle, EXTRA_THEMES, ROOT, type Launched } from './app'

const CORPUS = join(ROOT, 'test', 'corpus')

let run: Launched | null = null
test.afterEach(async () => {
  await run?.app.close().catch(() => {})
  run = null
})

function corpusCopy(name: string, dir: string) {
  const file = join(dir, name)
  copyFileSync(join(CORPUS, name), file)
  return file
}

async function cursorToEnd(page: Launched['page']) {
  await page.evaluate(() => {
    const v = window.editor!.view
    v.focus()
  })
  await page.keyboard.press('Control+End')
  // Ctrl+End moves the DOM selection natively; the editor state follows on `selectionchange`
  await expect.poll(() => page.evaluate(() => window.editor!.view.state.selection.from)).toBeGreaterThan(1)
}

test('Open a file', async ({}, info) => {
  const file = corpusCopy('01-basics.md', info.outputPath())
  run = await launch({ file, config: info.outputPath('config') })
  const { page } = run
  expect(await page.evaluate(() => window.editor!.markdown())).toBe(readFileSync(file, 'utf8'))
  await expect(page.locator('#write > h1').first()).toBeVisible()
  expect(await page.evaluate(() => document.querySelector('#write > :first-child')!.getAttribute('mdtype'))).toBe('heading')
})

test('Typing **x**: asterisks hidden outside the cursor, saving byte for byte', async ({}, info) => {
  const file = corpusCopy('01-basics.md', info.outputPath())
  const original = readFileSync(file)
  run = await launch({ file, config: info.outputPath('config') })
  const { page } = run

  // unchanged: saving gives the same bytes
  await cursorToEnd(page)
  await clickMenu(run!.app, 'file-save')
  await expect.poll(() => winTitle(run!.app)).not.toContain('•')
  // the title has no • before the save either: wait for the written file (it is not written atomically)
  await expect.poll(() => readFileSync(file).equals(original)).toBe(true)

  // type a new paragraph with bold text
  await page.keyboard.press('Enter')
  await page.keyboard.type('Neu **x** fertig')
  const strong = page.locator('#write strong', { hasText: /^x$/ })
  await expect(strong).toBeVisible()
  // cursor inside the paragraph: markup visible
  await page.keyboard.press('Home')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  const metaDisplay = () =>
    page.evaluate(() =>
      [...document.querySelectorAll('#write .md-focus .md-meta')].map((m) => getComputedStyle(m).display),
    )
  await expect.poll(metaDisplay).toEqual(['inline', 'inline'])
  // cursor out of the paragraph: markup hidden, text bold
  await page.click('#write > h1')
  await expect
    .poll(() => page.evaluate(() => document.querySelector('#write .md-focus')?.textContent?.includes('Neu')))
    .toBe(false)
  const hidden = await page.evaluate(() => {
    const p = [...document.querySelectorAll('#write > p')].pop()!
    return {
      metas: [...p.querySelectorAll('.md-meta')].map((m) => [m.textContent, getComputedStyle(m).display]),
      weight: Number(getComputedStyle(p.querySelector('strong')!).fontWeight),
      text: (p as HTMLElement).innerText,
    }
  })
  expect(hidden.metas).toEqual([
    ['**', 'none'],
    ['**', 'none'],
  ])
  expect(hidden.weight).toBeGreaterThanOrEqual(600)
  expect(hidden.text).toBe('Neu x fertig')

  await clickMenu(run!.app, 'file-save')
  await expect.poll(() => winTitle(run!.app)).not.toContain('•')
  const saved = readFileSync(file, 'utf8')
  expect(saved).toBe(await page.evaluate(() => window.editor!.markdown()))
  expect(saved.startsWith(original.toString('utf8').replace(/\n$/, ''))).toBe(true)
  expect(saved).toContain('\n\nNeu **x** fertig')
})

test('Switch theme from the menu, the choice is remembered', async ({}, info) => {
  const config = info.outputPath('config')
  const file = corpusCopy('01-basics.md', info.outputPath())
  run = await launch({ file, config, themeDir: true })
  const { app, page } = run
  const bg = () => page.evaluate(() => getComputedStyle(document.getElementById('write')!).backgroundColor)
  const theme = () => page.evaluate(() => document.documentElement.dataset.theme)

  expect(await theme()).toBe('blattwerk')
  expect(await bg()).toBe('rgb(253, 251, 254)')
  // own themes were put into the theme folder on start
  expect(existsSync(join(config, 'blattwerk/themes/blattwerk.css'))).toBe(true)

  await clickMenu(app, 'theme-light-blattwerk-dark')
  await expect.poll(theme).toBe('blattwerk-dark')
  expect(await bg()).toBe('rgb(31, 27, 39)')
  const settings = JSON.parse(readFileSync(join(config, 'blattwerk/settings.json'), 'utf8'))
  expect(settings.theme.light).toBe('blattwerk-dark')

  // order after the base: theme, base.user.css, {theme}.user.css
  const order = await page.evaluate(() => [...document.querySelectorAll('head link[rel=stylesheet]')].map((l) => l.id))
  expect(order).toEqual(['bg_css', 'theme_css', 'base_user_css', 'theme_user_css'])
})

test('A theme from the extra theme folder loads with its imported sheets', async ({}, info) => {
  test.skip(!EXTRA_THEMES, 'BLATTWERK_EXTRA_THEMES is not set')
  const config = info.outputPath('config')
  const file = corpusCopy('01-basics.md', info.outputPath())
  run = await launch({ file, config, themeDir: true })
  const { app, page } = run
  const bg = () => page.evaluate(() => getComputedStyle(document.getElementById('write')!).backgroundColor)
  const theme = () => page.evaluate(() => document.documentElement.dataset.theme)

  await clickMenu(app, 'theme-light-night')
  await expect.poll(theme).toBe('night')
  // night pulls three sheets in with relative @import; its Mermaid sheet sets --mermaid-theme
  const mermaid = await page.evaluate(() =>
    getComputedStyle(document.documentElement).getPropertyValue('--mermaid-theme').trim(),
  )
  expect(mermaid).not.toBe('')
  expect(mermaid).not.toBe('default')
  expect(await bg()).not.toBe('rgb(253, 251, 254)')
})

test('User CSS loads after the theme', async ({}, info) => {
  const config = info.outputPath('config')
  const themes = join(config, 'blattwerk/themes')
  cpSync(join(ROOT, 'themes'), themes, { recursive: true })
  writeFileSync(join(themes, 'base.user.css'), '#write { background: rgb(1, 2, 3); }\n')
  writeFileSync(join(themes, 'blattwerk.user.css'), '#write { color: rgb(4, 5, 6); }\n')
  run = await launch({ config })
  const s = await run.page.evaluate(() => {
    const w = getComputedStyle(document.getElementById('write')!)
    return [w.backgroundColor, w.color]
  })
  expect(s).toEqual(['rgb(1, 2, 3)', 'rgb(4, 5, 6)'])
})

test('Dark system mode takes the dark theme', async ({}, info) => {
  run = await launch({ config: info.outputPath('config'), args: ['--color-mode=dark'] })
  expect(await run.page.evaluate(() => document.documentElement.dataset.theme)).toBe('blattwerk-dark')
  expect(await run.page.evaluate(() => matchMedia('(prefers-color-scheme: dark)').matches)).toBe(true)
})

test('Images: relative path loads, a missing image gets md-img-error', async ({}, info) => {
  const dir = info.outputPath()
  const file = corpusCopy('07-links-images.md', dir)
  // the corpus document refers to its images by these names
  mkdirSync(join(dir, 'bilder'), { recursive: true })
  for (const [name, file] of [['rosa.png', 'rose.png'], ['flieder.png', 'lilac.png'], ['lila.png', 'purple.png']]) copyFileSync(join(CORPUS, 'images', file), join(dir, 'bilder', name))
  run = await launch({ file, config: info.outputPath('config') })
  const { page } = run
  await expect
    .poll(() =>
      page.evaluate(() => {
        const imgs = [...document.querySelectorAll<HTMLImageElement>('#write .md-image-preview img')]
        return imgs.filter((i) => i.complete && i.naturalWidth > 0).length
      }),
    )
    .toBeGreaterThanOrEqual(3)
  await expect(page.locator('#write span.md-image.md-img-error:not(.md-image-preview)').first()).toBeAttached()
  // the broken picture shows its source instead
  const broken = await page.evaluate(() => {
    const p = [...document.querySelectorAll('#write p')].find((e) => e.textContent!.includes('gibt-es-nicht'))!
    return (p as HTMLElement).innerText
  })
  expect(broken).toContain('![Fehlendes Bild](bilder/gibt-es-nicht.png)')
})

test('Closing with changes: Save / Don\'t Save / Cancel', async ({}, info) => {
  const file = corpusCopy('01-basics.md', info.outputPath())
  const original = readFileSync(file, 'utf8')
  run = await launch({ file, config: info.outputPath('config') })
  const { app, page } = run
  await cursorToEnd(page)
  await page.keyboard.type('X')
  await expect.poll(() => winTitle(app)).toContain('•')

  const answer = (n: number) =>
    app.evaluate(({ dialog }, n) => {
      ;(globalThis as unknown as Record<string, number>).__asked = 0
      dialog.showMessageBoxSync = ((..._a: unknown[]) => {
        ;(globalThis as unknown as Record<string, number>).__asked++
        return n
      }) as typeof dialog.showMessageBoxSync
    }, n)
  const closeWindow = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close())

  await answer(2) // Abbrechen
  await closeWindow()
  expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(1)
  expect(readFileSync(file, 'utf8')).toBe(original)

  await answer(0) // Speichern
  const closed = app.waitForEvent('close')
  await closeWindow()
  await closed
  run = null
  expect(readFileSync(file, 'utf8')).toBe(original.replace(/\n$/, 'X\n'))
})
