// Import: other formats to markdown through Pandoc. The result is written next to the source
// as <name>.md (numbered if that exists), media into <name>.assets.

import { existsSync, writeFileSync } from 'node:fs'
import { basename, dirname, extname, join } from 'node:path'
import { checkVersion, importArgs, requirePandoc, run } from './pandoc'
import { t } from '../../i18n'

export function freeName(dir: string, name: string, ext: string) {
  let p = join(dir, `${name}${ext}`)
  for (let n = 2; existsSync(p); n++) p = join(dir, `${name} (${n})${ext}`)
  return p
}

/** Converts `input`; returns the path of the new markdown file. `pandocPath` '' = search PATH. */
export async function importFile(input: string, pandocPath: string): Promise<string> {
  const bin = requirePandoc(pandocPath)
  await checkVersion(bin)
  const dir = dirname(input)
  const r = await run(bin, importArgs(input), { cwd: dir })
  if (r.code !== 0) throw new Error(t('errors.importFailedFrom', { name: basename(input), stderr: r.stderr.trim() }))
  const out = freeName(dir, basename(input, extname(input)), '.md')
  writeFileSync(out, r.stdout)
  return out
}
