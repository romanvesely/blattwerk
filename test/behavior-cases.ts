// Behavior cases test/cases/<ID>.md: reading the case files (never written) and the
// wtype-like key notation. Used by test/behavior.test.ts (jsdom) and e2e/behavior.spec.ts (app).
import { readFileSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'

export const ROOT = resolve(import.meta.dirname, '..')
const DIR = join(ROOT, 'test/cases')

/** Cases that only run for information: the intended behavior is still open. */
export const TODO: Record<string, string> = {
  'A-18': 'reservation: Ctrl+0 right after typing, interpretation open',
  'A-20': 'reservation: hashes stay as text, check again with a finished heading',
  'A-24': 'reservation: selection not certain',
  'A-25': 'reservation: repeat shortcut on Linux open',
}

export interface Case {
  id: string
  title: string
  input: string[]
  expected: string
}

export function readCase(file: string): Case {
  const src = readFileSync(join(DIR, file), 'utf8')
  const id = file.replace(/\.md$/, '')
  const title = /^# [^:]+: (.*)$/m.exec(src)?.[1] ?? ''
  const keys = src.slice(src.indexOf('## Keys'), src.indexOf('## Expected'))
  const input = [...keys.matchAll(/^- `(.*)`$/gm)].map((m) => m[1])
  // the hex dump is the exact byte sequence
  const result = src.slice(src.indexOf('## Expected'))
  const hex = /^```text\n([0-9a-f \n]*)^```/m.exec(result)
  if (!hex) throw new Error(id + ': no bytes')
  const bytes = hex[1].trim().split(/\s+/).filter(Boolean).map((h) => parseInt(h, 16))
  return { id, title, input, expected: Buffer.from(bytes).toString('utf8') }
}

export type Step = { text: string } | { key: string } | { down: string } | { up: string } | { wait: true }

/** wtype-like notation: "text" or 'text', -k key, -M/-m modifier, bare words are text; `wait n` is a pause. */
export function tokenize(line: string): Step[] {
  if (/^wait\b/.test(line)) return [{ wait: true }]
  const steps: Step[] = []
  let i = 0
  const word = () => {
    const m = /^\S+/.exec(line.slice(i))!
    i += m[0].length
    return m[0]
  }
  while (i < line.length) {
    const c = line[i]
    if (c === ' ') {
      i++
    } else if (c === '"') {
      let s = ''
      i++
      while (line[i] !== '"') {
        if (line[i] === '\\' && '\\"$`'.includes(line[i + 1])) i++
        s += line[i++]
      }
      i++
      steps.push({ text: s })
    } else if (c === "'") {
      const j = line.indexOf("'", i + 1)
      steps.push({ text: line.slice(i + 1, j) })
      i = j + 1
    } else {
      const w = word()
      if (w === '-k') {
        i++
        steps.push({ key: word() })
      } else if (w === '-M' || w === '-m') {
        i++
        steps.push(w === '-M' ? { down: word() } : { up: word() })
      } else steps.push({ text: w })
    }
  }
  return steps
}

/** X keysym names to KeyboardEvent.key; printable ones type their character. */
export const KEYS: Record<string, string> = {
  Return: 'Enter', Left: 'ArrowLeft', Right: 'ArrowRight', Up: 'ArrowUp', Down: 'ArrowDown',
  Home: 'Home', End: 'End', Tab: 'Tab', BackSpace: 'Backspace', Delete: 'Delete',
  minus: '-', equal: '=', grave: '`', backslash: '\\', bracketright: ']', bracketleft: '[',
}

export const allCases = () =>
  readdirSync(DIR)
    .filter((f) => /^[ABCD]-\d+[a-z]?\.md$/.test(f))
    .map(readCase)
    .sort((a, b) => a.id.localeCompare(b.id, 'de', { numeric: true }))
