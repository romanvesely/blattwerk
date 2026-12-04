// Emoji short codes as on GitHub (`:smile:`, `:+1:`, `:tada:`), from the data of markdown-it-emoji.

import data from 'markdown-it-emoji/lib/data/full.mjs'

/** All short codes in the order of the data (grouped, the common ones first within a group). */
export const EMOJI_NAMES = Object.keys(data)

/** The emoji for a short code without colons, or undefined for an unknown name. */
export function emojiChar(name: string): string | undefined {
  return Object.hasOwn(data, name) ? data[name] : undefined
}

/** Characters a short code consists of. */
export const isEmojiNameChar = (c: number) =>
  (c >= 0x61 && c <= 0x7a) || (c >= 0x30 && c <= 0x39) || c === 0x5f || c === 0x2b || c === 0x2d
