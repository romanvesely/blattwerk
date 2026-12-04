// Matching a key press against a menu accelerator ("CmdOrCtrl+Shift+=", "F8", "Ctrl+Alt+F").
// The main process uses it to run menu items from the window's key events, so shortcuts behave the
// same for real and scripted input, and user key bindings need no restart.

export interface KeyInput {
  key: string
  code: string
  control: boolean
  shift: boolean
  alt: boolean
  meta: boolean
}

const CODE: Record<string, string> = {
  '/': 'Slash', ',': 'Comma', '.': 'Period', ';': 'Semicolon', "'": 'Quote', '`': 'Backquote',
  '[': 'BracketLeft', ']': 'BracketRight', '\\': 'Backslash', '=': 'Equal', plus: 'Equal', '-': 'Minus',
  minus: 'Minus', space: 'Space', enter: 'Enter', return: 'Enter', tab: 'Tab', backspace: 'Backspace',
  delete: 'Delete', insert: 'Insert', escape: 'Escape', esc: 'Escape', up: 'ArrowUp', down: 'ArrowDown',
  left: 'ArrowLeft', right: 'ArrowRight', home: 'Home', end: 'End', pageup: 'PageUp', pagedown: 'PageDown',
}

function codeOf(token: string): string | null {
  const t = token.toLowerCase()
  if (CODE[t]) return CODE[t]
  if (/^[a-z]$/.test(t)) return 'Key' + t.toUpperCase()
  if (/^[0-9]$/.test(t)) return 'Digit' + t
  if (/^f([1-9]|1[0-9]|2[0-4])$/.test(t)) return t.toUpperCase()
  return null
}

/**
 * Does `input` press `accelerator`? Modifiers must match exactly; the key by name or by US key position.
 * CmdOrCtrl is the Command key on macOS and Ctrl elsewhere, as in Electron's menus.
 */
export function matchAccelerator(accelerator: string, input: KeyInput, platform: NodeJS.Platform | string = process.platform): boolean {
  const parts = accelerator.split('+')
  // "Ctrl++" style: the last token is "+" itself
  let key = parts.pop()!
  if (key === '' && parts[parts.length - 1] === '') {
    parts.pop()
    key = '+'
  }
  const mods = new Set(parts.map((p) => p.trim().toLowerCase()))
  const cmdOrCtrl = mods.has('cmdorctrl') || mods.has('commandorcontrol')
  const mac = platform === 'darwin'
  const want = {
    control: mods.has('ctrl') || mods.has('control') || (cmdOrCtrl && !mac),
    shift: mods.has('shift'),
    alt: mods.has('alt') || mods.has('option') || mods.has('altgr'),
    meta: mods.has('super') || mods.has('meta') || mods.has('cmd') || mods.has('command') || (cmdOrCtrl && mac),
  }
  if (want.control !== input.control || want.shift !== input.shift || want.alt !== input.alt || want.meta !== input.meta) return false
  if (key.toLowerCase() === input.key.toLowerCase()) return true
  const code = codeOf(key)
  return code !== null && code === input.code
}
