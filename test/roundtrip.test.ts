import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs'
import { join, relative } from 'node:path'
import { EditorState } from 'prosemirror-state'
import type { Node } from 'prosemirror-model'
import { parse } from '../src/editor/parse'
import { serialize } from '../src/editor/serialize'
import { schema } from '../src/editor/schema'

const root = join(__dirname, '..')
function mdFiles(dir: string): string[] {
  if (!existsSync(dir)) return []
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f)
    if (statSync(p).isDirectory()) return mdFiles(p)
    return f.endsWith('.md') ? [p] : []
  })
}
const files = [...mdFiles(join(root, 'test', 'corpus')), ...mdFiles(join(root, 'test', 'fixtures'))]

describe('load + save without edits is byte-identical', () => {
  it('has files', () => expect(files.length).toBeGreaterThan(0))
  for (const f of files) {
    it(relative(root, f), () => {
      const src = readFileSync(f, 'utf8')
      const { doc, session } = parse(src)
      expect(serialize(doc, session)).toBe(src)
    })
  }
})

/** All paragraphs with a single source line, with their position. */
function singleLineParagraphs(doc: Node) {
  const out: { pos: number; node: Node }[] = []
  doc.descendants((n, pos) => {
    if (n.type === schema.nodes.paragraph && n.textContent && !n.textContent.includes('\n')) out.push({ pos, node: n })
    return true
  })
  return out
}

describe('editing any one-line paragraph changes only that line', () => {
  for (const f of files) {
    it(relative(root, f), () => {
      const src = readFileSync(f, 'utf8')
      const { doc } = parse(src)
      const paras = singleLineParagraphs(doc)
      const bad: string[] = []
      for (const { pos, node } of paras) {
        const { doc: d2, session } = parse(src)
        const o = session.orig.get(node.attrs.sid)!
        let state = EditorState.create({ doc: d2 })
        state = state.apply(state.tr.insertText(' NEU', pos + 1 + node.content.size))
        const out = serialize(state.doc, session)
        // expected: the paragraph's line gets " NEU" before its line ending
        const line = o.lines[0]
        const lineStart = findLineStart(src, session, node.attrs.sid)
        const body = line.replace(/\r?\n$/, '')
        const expected = src.slice(0, lineStart) + body + ' NEU' + line.slice(body.length) + src.slice(lineStart + line.length)
        if (out !== expected) bad.push(JSON.stringify(node.textContent))
      }
      expect(bad).toEqual([])
    })
  }
})

/** Byte offset of a node's first source line. */
function findLineStart(src: string, session: ReturnType<typeof parse>['session'], sid: number): number {
  const lines = src.match(/[^\n]*\n|[^\n]+$/g) ?? []
  return lines.slice(0, session.orig.get(sid)!.line).join('').length
}
