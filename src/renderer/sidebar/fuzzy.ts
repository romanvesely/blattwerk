// Fuzzy matching for Open Quickly: query letters in order, scored by how compact and well placed they are.

import { lastSep } from '../../platform'

export interface FuzzyMatch {
  score: number
  /** indices in the matched string */
  positions: number[]
}

const isBoundary = (s: string, i: number) => i === 0 || /[\s/\\._\-]/.test(s[i - 1]) || (/[a-z]/.test(s[i - 1]) && /[A-Z]/.test(s[i]))

/**
 * Match `query` against `text` (case-insensitive). Spaces in the query are ignored.
 * Returns null when the letters do not all appear in order.
 */
export function fuzzyMatch(query: string, text: string): FuzzyMatch | null {
  const q = query.replace(/\s+/g, '').toLowerCase()
  if (!q) return { score: 0, positions: [] }
  const t = text.toLowerCase()
  let qi = 0
  for (let i = 0; i < t.length && qi < q.length; i++) if (t[i] === q[qi]) qi++
  if (qi < q.length) return null
  const positions: number[] = []
  // prefer contiguous substring if present
  const sub = t.indexOf(q)
  if (sub >= 0) for (let k = 0; k < q.length; k++) positions.push(sub + k)
  else {
    let j = 0
    for (let i = 0; i < t.length && j < q.length; i++) if (t[i] === q[j]) {
      positions.push(i)
      j++
    }
  }
  let score = 0
  for (let k = 0; k < positions.length; k++) {
    const p = positions[k]
    score += 1
    if (isBoundary(text, p)) score += 3
    if (k > 0 && positions[k - 1] === p - 1) score += 4
    if (text[p] === query.replace(/\s+/g, '')[k]) score += 0.5
  }
  score -= (positions[positions.length - 1] - positions[0] + 1 - q.length) * 0.5
  if (sub === 0) score += 6
  return { score, positions }
}

export interface Ranked<T> {
  item: T
  score: number
  positions: number[]
}

/**
 * Rank items by fuzzy score on their file name, falling back to the whole path.
 * Name matches beat path matches; ties go to the shorter path.
 */
export function rankPaths<T>(query: string, items: T[], path: (t: T) => string, limit = 50): Ranked<T>[] {
  const out: Ranked<T>[] = []
  for (const item of items) {
    const p = path(item)
    const cut = lastSep(p) + 1
    const name = p.slice(cut)
    const m = fuzzyMatch(query, name)
    if (m) {
      out.push({ item, score: m.score + 10, positions: m.positions.map((x) => x + cut) })
      continue
    }
    const mp = fuzzyMatch(query, p)
    if (mp) out.push({ item, score: mp.score, positions: mp.positions })
  }
  out.sort((a, b) => b.score - a.score || path(a.item).length - path(b.item).length)
  return out.slice(0, limit)
}
