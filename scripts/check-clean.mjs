// Reports German umlauts and sharp s in versioned text files (names and content), so that German
// text outside the German translation and the deliberate test data is noticed.
// Run via `npm run check:clean`; exits with 1 when something is found.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')

// German on purpose: the German UI, test documents and their snapshots
const SKIP_DIRS = ['src/i18n/de/', 'test/corpus/', 'test/cases/', 'test/fixtures/']
const SKIP_PARTS = ['/__snapshots__/']
// files whose German text is deliberate test data
const EXCEPTIONS = {
  THIRD_PARTY_LICENSES: 'third-party license texts',
  'test/i18n.test.ts': 'checks German UI strings',
  'test/prefs.test.ts': 'checks the German config template',
  'e2e/language.spec.ts': 'checks the German UI',
  'test/blocks.test.ts': 'German UI strings and corpus content',
  'e2e/export.spec.ts': 'headings of the corpus documents',
  'e2e/documents.spec.ts': 'windows-1252 round trip',
  'test/encoding.test.ts': 'encoding round trips',
  'test/search.test.ts': 'case folding of non-ASCII letters',
  'test/sidebar.test.ts': 'hit columns after non-ASCII letters',
  'test/inline-diff.test.ts': 'non-ASCII URLs',
  'test/links.test.ts': 'anchors from non-ASCII headings',
  'test/editor.test.ts': 'non-ASCII alt text and heading slugs',
  'test/images.test.ts': 'non-ASCII image paths',
}

const pattern = /[\u00e4\u00f6\u00fc\u00c4\u00d6\u00dc\u00df]/
const files = execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' }).split('\0').filter(Boolean)
const found = []
for (const file of files) {
  if (SKIP_DIRS.some((d) => file.startsWith(d)) || SKIP_PARTS.some((p) => file.includes(p)) || file in EXCEPTIONS) continue
  if (pattern.test(file)) found.push(`${file}: file name`)
  let buf
  try {
    buf = readFileSync(resolve(root, file))
  } catch {
    continue // deleted in the working tree
  }
  if (buf.subarray(0, 8000).includes(0)) continue // binary
  buf.toString('utf8').split('\n').forEach((line, i) => {
    if (pattern.test(line)) found.push(`${file}:${i + 1}: ${line.trim().slice(0, 120)}`)
  })
}

if (found.length) {
  console.log(found.join('\n'))
  console.log(`\n${found.length} line(s) with umlauts or sharp s`)
  process.exit(1)
}
console.log(`clean: ${files.length} files checked`)
