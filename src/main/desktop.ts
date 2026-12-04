// Desktop conventions that differ per system. Pure, so tests check every system.

import { posix, win32 } from 'node:path'

/** Path functions of `platform` (Windows: backslashes, drive letters). */
export const pathFor = (platform: NodeJS.Platform) => (platform === 'win32' ? win32 : posix)

/** macOS keeps the program running without windows; elsewhere closing the last window quits. */
export const quitWhenAllClosed = (platform: NodeJS.Platform) => platform !== 'darwin'

/** Window title and the name in the title bar: file name, or `untitled` for a new document. */
export function windowTitle(path: string | null, dirty: boolean, untitled: string, platform: NodeJS.Platform) {
  const name = path ? pathFor(platform).basename(path) : untitled
  return { name, title: `${dirty ? '• ' : ''}${name} – blattwerk` }
}
