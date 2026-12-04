// The behavior cases once more with the real keyboard in the app,
// to make sure the jsdom runner (test/behavior.test.ts) does not pass for the wrong reasons.
import { test, expect } from '@playwright/test'
import { launch, type Launched } from './app'
import { allCases, tokenize, TODO } from '../test/behavior-cases'

let run: Launched | null = null
test.afterEach(async () => {
  await run?.app.close().catch(() => {})
  run = null
})

/** X keysym names to Playwright key names. */
const KEY: Record<string, string> = {
  Return: 'Enter', Left: 'ArrowLeft', Right: 'ArrowRight', Up: 'ArrowUp', Down: 'ArrowDown',
  Home: 'Home', End: 'End', Tab: 'Tab', BackSpace: 'Backspace', Delete: 'Delete',
  minus: 'Minus', equal: 'Equal', grave: 'Backquote', backslash: 'Backslash', bracketright: 'BracketRight', bracketleft: 'BracketLeft',
}
const MOD: Record<string, string> = { ctrl: 'Control', shift: 'Shift', alt: 'Alt' }
const PRINTABLE: Record<string, string> = { minus: '-', equal: '=', grave: '`', backslash: '\\', bracketright: ']', bracketleft: '[' }

test('behavior cases with the real keyboard', async ({}, info) => {
  test.setTimeout(120_000)
  run = await launch({ config: info.outputPath('config') })
  const { page } = run
  const wrong: string[] = []
  for (const c of allCases()) {
    if (TODO[c.id]) continue
    await page.evaluate(() => {
      window.editor!.load('')
      window.editor!.view.focus()
    })
    const mods: string[] = []
    for (const line of c.input) {
      for (const step of tokenize(line)) {
        if ('wait' in step) continue
        if ('down' in step) mods.push(MOD[step.down])
        else if ('up' in step) mods.splice(mods.indexOf(MOD[step.up]), 1)
        else {
          const keys = 'key' in step ? [step.key] : [...step.text]
          for (const k of keys) {
            const plain = !mods.some((m) => m !== 'Shift')
            if (plain && 'text' in step) await page.keyboard.type(k)
            else if (plain && !mods.length && PRINTABLE[k]) await page.keyboard.type(PRINTABLE[k])
            else {
              const name = KEY[k] ?? (/^\d$/.test(k) && mods.includes('Shift') ? 'Digit' + k : k)
              await page.keyboard.press([...mods, name].join('+'))
            }
          }
        }
      }
    }
    const got = await page.evaluate(() => window.editor!.markdown())
    if (got !== c.expected) wrong.push(`${c.id}: got ${JSON.stringify(got)}, expected ${JSON.stringify(c.expected)}`)
  }
  await page.evaluate(() => window.editor!.markSaved()) // no save question on close
  expect(wrong).toEqual([])
})
