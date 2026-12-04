// Languages of code fences: names and aliases from CodeMirror's mode list plus a few short
// forms, about forty common modes loaded with the editor, the others on first use.

import CodeMirror from 'codemirror'
import 'codemirror/mode/meta.js'
import 'codemirror/mode/javascript/javascript.js'
import 'codemirror/mode/jsx/jsx.js'
import 'codemirror/mode/python/python.js'
import 'codemirror/mode/rust/rust.js'
import 'codemirror/mode/go/go.js'
import 'codemirror/mode/clike/clike.js'
import 'codemirror/mode/css/css.js'
import 'codemirror/mode/sass/sass.js'
import 'codemirror/mode/xml/xml.js'
import 'codemirror/mode/htmlmixed/htmlmixed.js'
import 'codemirror/mode/markdown/markdown.js'
import 'codemirror/mode/gfm/gfm.js'
import 'codemirror/mode/yaml/yaml.js'
import 'codemirror/mode/toml/toml.js'
import 'codemirror/mode/shell/shell.js'
import 'codemirror/mode/powershell/powershell.js'
import 'codemirror/mode/sql/sql.js'
import 'codemirror/mode/php/php.js'
import 'codemirror/mode/ruby/ruby.js'
import 'codemirror/mode/swift/swift.js'
import 'codemirror/mode/lua/lua.js'
import 'codemirror/mode/perl/perl.js'
import 'codemirror/mode/r/r.js'
import 'codemirror/mode/haskell/haskell.js'
import 'codemirror/mode/clojure/clojure.js'
import 'codemirror/mode/dart/dart.js'
import 'codemirror/mode/dockerfile/dockerfile.js'
import 'codemirror/mode/diff/diff.js'
import 'codemirror/mode/julia/julia.js'
import 'codemirror/mode/erlang/erlang.js'
import 'codemirror/mode/fortran/fortran.js'
import 'codemirror/mode/groovy/groovy.js'
import 'codemirror/mode/stex/stex.js'
import 'codemirror/mode/nginx/nginx.js'
import 'codemirror/mode/properties/properties.js'
import 'codemirror/mode/protobuf/protobuf.js'
import 'codemirror/mode/cmake/cmake.js'
import 'codemirror/mode/commonlisp/commonlisp.js'
import 'codemirror/mode/scheme/scheme.js'
import 'codemirror/mode/mllike/mllike.js'
import 'codemirror/mode/pascal/pascal.js'
import 'codemirror/mode/vb/vb.js'
import 'codemirror/mode/octave/octave.js'
import 'codemirror/mode/http/http.js'

/** Short forms written in fences that CodeMirror's list does not know by name. */
const ALIAS: Record<string, string> = {
  py: 'python', py3: 'python', python3: 'python', rs: 'rust', golang: 'go', kt: 'kotlin',
  'c++': 'c++', cc: 'c++', h: 'c', hpp: 'c++', md: 'markdown', yml: 'yaml', sh: 'bash', shell: 'bash',
  console: 'bash', ps1: 'powershell', ps: 'powershell', rb: 'ruby', pl: 'perl', hs: 'haskell', clj: 'clojure',
  jl: 'julia', erl: 'erlang', tex: 'latex', latex: 'latex', html: 'html', htm: 'html', xml: 'xml', svg: 'xml',
  json: 'json', jsonc: 'json', js: 'javascript', mjs: 'javascript', cjs: 'javascript', ts: 'typescript',
  docker: 'dockerfile', ini: 'properties', conf: 'nginx', ml: 'ocaml', patch: 'diff', proto: 'protobuf',
  objc: 'objective-c', 'objective-c': 'objective-c', cs: 'c#', csharp: 'c#', vue: 'vue', sass: 'sass',
}

interface ModeInfo {
  name: string
  mime?: string
  mimes?: string[]
  mode: string
  ext?: string[]
  alias?: string[]
}

const cm = CodeMirror as unknown as {
  modeInfo: ModeInfo[]
  modes: Record<string, unknown>
  findModeByName(name: string): ModeInfo | undefined
  findModeByExtension(ext: string): ModeInfo | undefined
}

const cache = new Map<string, ModeInfo | null>()

/** CodeMirror mode for a fence language, or null (plain text). */
export function modeFor(lang: string): ModeInfo | null {
  const l = lang.trim().toLowerCase()
  if (!l) return null
  if (cache.has(l)) return cache.get(l)!
  const name = ALIAS[l] ?? l
  const info = cm.findModeByName(name) ?? cm.findModeByExtension(l) ?? null
  const usable = info && info.mode !== 'null' ? info : null
  cache.set(l, usable)
  return usable
}

const lazy = import.meta.glob('../../../node_modules/codemirror/mode/*/*.js')

/** Loads a mode not bundled with the editor (once). */
export async function loadMode(mode: string): Promise<void> {
  if (cm.modes[mode]) return
  const load = lazy[`../../../node_modules/codemirror/mode/${mode}/${mode}.js`]
  if (load) await load().catch(() => {})
}

let names: string[] | null = null

/** Names for completion in the language field: lower-case names and aliases, short forms first. */
export function langNames(): string[] {
  if (names) return names
  const set = new Set<string>()
  for (const m of cm.modeInfo) {
    if (m.mode === 'null') continue
    set.add(m.name.toLowerCase())
    for (const a of m.alias ?? []) set.add(a.toLowerCase())
  }
  for (const a of Object.keys(ALIAS)) set.add(a)
  set.add('mermaid').add('sequence').add('flow').add('math')
  names = [...set].sort((a, b) => a.length - b.length || a.localeCompare(b))
  return names
}
