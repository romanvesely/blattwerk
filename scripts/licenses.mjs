// Writes THIRD_PARTY_LICENSES: name, version, license and license text of everything the packages
// ship besides blattwerk's own code. That is the production dependency tree from package-lock.json
// (bundled into out/ by vite, or copied as data like the dictionaries), Electron itself, the
// ripgrep executable with what it is built from, and the glyph in the application icon.
// Usage: node scripts/licenses.mjs (after npm ci); commit the result.
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const lock = JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf8'))
const LICENSE_FILE = /^(licen[cs]e|copying|notice)(\.(md|txt|markdown|electron\.txt))?$/i
const RULE = '-'.repeat(80)

// shipped as separate data files, not linked with or compiled into blattwerk's code
const DATA_NOTES = {
  'dictionary-de':
    'The German Hunspell dictionary (igerman98) is distributed under the GNU General Public\n' +
    'License, version 2 or 3. blattwerk ships it unmodified as separate data files\n' +
    '(node_modules/dictionary-de/index.aff and index.dic inside resources/app.asar) and reads\n' +
    'them at run time for spell checking. It is not part of blattwerk\'s MIT licensed code and\n' +
    'does not change that license. Source: https://github.com/wooorm/dictionaries (dictionaries/de),\n' +
    'upstream: https://www.j3e.de/ispell/igerman98/',
}

// packages whose package.json names no license: taken from their license file
const LICENSE_FROM_FILE = { 'eve-raphael': 'Apache-2.0', khroma: 'MIT' }

const NOTES = {
  '@vscode/ripgrep':
    'Shipped as its platform package @vscode/ripgrep-<system>-<architecture> of the same version\n' +
    'and license, which holds the ripgrep executable (see the entries ripgrep and PCRE2).',
}

// ripgrep: the executable of @vscode/ripgrep (built by https://github.com/microsoft/ripgrep-prebuilt)
const RIPGREP_LICENSE = `This project is dual-licensed under the Unlicense and MIT licenses.

You may use this code under the terms of either license.

The MIT License (MIT)

Copyright (c) 2015 Andrew Gallant

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.

This is free and unencumbered software released into the public domain.

Anyone is free to copy, modify, publish, use, compile, sell, or
distribute this software, either in source code form or as a compiled
binary, for any purpose, commercial or non-commercial, and by any
means.

In jurisdictions that recognize copyright laws, the author or authors
of this software dedicate any and all copyright interest in the
software to the public domain. We make this dedication for the benefit
of the public at large and to the detriment of our heirs and
successors. We intend this dedication to be an overt act of
relinquishment in perpetuity of all present and future rights to this
software under copyright law.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT.
IN NO EVENT SHALL THE AUTHORS BE LIABLE FOR ANY CLAIM, DAMAGES OR
OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE,
ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR
OTHER DEALINGS IN THE SOFTWARE.

For more information, please refer to <http://unlicense.org/>`

const RIPGREP_NOTE =
  'The executable is built from ripgrep and its Rust dependencies (MIT, Apache-2.0 or Unlicense;\n' +
  'listed in Cargo.lock of the ripgrep release). On Linux it is statically linked with the musl C\n' +
  'library (MIT License, https://musl.libc.org).'

// PCRE2 is compiled into the ripgrep executable (the --pcre2 option)
const PCRE2_LICENSE = `PCRE2 License
=============

| SPDX-License-Identifier: | BSD-3-Clause WITH PCRE2-exception |
|---------|-------|

PCRE2 is a library of functions to support regular expressions whose syntax
and semantics are as close as possible to those of the Perl 5 language.

Releases 10.00 and above of PCRE2 are distributed under the terms of the "BSD"
licence, as specified below, with one exemption for certain binary
redistributions. The documentation for PCRE2, supplied in the "doc" directory,
is distributed under the same terms as the software itself. The data in the
testdata directory is not copyrighted and is in the public domain.

The basic library functions are written in C and are freestanding. Also
included in the distribution is a just-in-time compiler that can be used to
optimize pattern matching. This is an optional feature that can be omitted when
the library is built.


COPYRIGHT
---------

### The basic library functions

    Written by:       Philip Hazel
    Email local part: Philip.Hazel
    Email domain:     gmail.com

    Retired from University of Cambridge Computing Service,
    Cambridge, England.

    Copyright (c) 1997-2007 University of Cambridge
    Copyright (c) 2007-2024 Philip Hazel
    All rights reserved.

### PCRE2 Just-In-Time compilation support

    Written by:       Zoltan Herczeg
    Email local part: hzmester
    Email domain:     freemail.hu

    Copyright (c) 2010-2024 Zoltan Herczeg
    All rights reserved.

### Stack-less Just-In-Time compiler

    Written by:       Zoltan Herczeg
    Email local part: hzmester
    Email domain:     freemail.hu

    Copyright (c) 2009-2024 Zoltan Herczeg
    All rights reserved.

### All other contributions

Many other contributors have participated in the authorship of PCRE2. As PCRE2
has never required a Contributor Licensing Agreement, or other copyright
assignment agreement, all contributions have copyright retained by each
original contributor or their employer.


THE "BSD" LICENCE
-----------------

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

* Redistributions of source code must retain the above copyright notices,
  this list of conditions and the following disclaimer.

* Redistributions in binary form must reproduce the above copyright
  notices, this list of conditions and the following disclaimer in the
  documentation and/or other materials provided with the distribution.

* Neither the name of the University of Cambridge nor the names of any
  contributors may be used to endorse or promote products derived from this
  software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS"
AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE
IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE
ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT OWNER OR CONTRIBUTORS BE
LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR
CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF
SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS
INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN
CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE)
ARISING IN ANY WAY OUT OF THE USE OF THIS SOFTWARE, EVEN IF ADVISED OF THE
POSSIBILITY OF SUCH DAMAGE.


EXEMPTION FOR BINARY LIBRARY-LIKE PACKAGES
------------------------------------------

The second condition in the BSD licence (covering binary redistributions) does
not apply all the way down a chain of software. If binary package A includes
PCRE2, it must respect the condition, but if package B is software that
includes package A, the condition is not imposed on package B unless it uses
PCRE2 independently.

End`

const ICON_NOTE =
  'The leaf in the application icon (build/icon.svg, build/icon-small.svg and the images made from\n' +
  'them) is the symbol "eco" from Material Symbols by Google. The rest of the icon is part of\n' +
  'blattwerk.'

function licenseText(dir) {
  const files = readdirSync(dir).filter((f) => LICENSE_FILE.test(f)).sort()
  return files.map((f) => readFileSync(join(dir, f), 'utf8').replace(/\r\n/g, '\n').trimEnd()).join('\n\n')
}

function licenseName(pkg) {
  if (typeof pkg.license === 'string') return pkg.license
  if (pkg.license?.type) return pkg.license.type
  if (Array.isArray(pkg.licenses)) return pkg.licenses.map((l) => l.type ?? l).join(' OR ')
  return LICENSE_FROM_FILE[pkg.name] ?? 'UNKNOWN'
}

const repoUrl = (pkg) => {
  const r = typeof pkg.repository === 'string' ? pkg.repository : pkg.repository?.url
  return r ? r.replace(/^git\+/, '').replace(/\.git$/, '') : pkg.homepage ?? ''
}

const entries = new Map()
const add = (dir) => {
  const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
  const key = `${pkg.name}@${pkg.version}`
  if (entries.has(key)) return
  entries.set(key, { name: pkg.name, version: pkg.version, license: licenseName(pkg), url: repoUrl(pkg), text: licenseText(dir) })
}

for (const [path, info] of Object.entries(lock.packages)) {
  if (!path || info.dev || info.link) continue
  const dir = join(root, path)
  if (!existsSync(join(dir, 'package.json'))) continue // optional package for another system
  const name = path.split('node_modules/').pop()
  if (name.startsWith('@types/')) continue // types only, not shipped
  if (name.startsWith('@vscode/ripgrep-')) continue // one per system: covered by @vscode/ripgrep
  add(dir)
}
add(join(root, 'node_modules/electron'))

// versions of ripgrep and PCRE2 as the installed executable reports them
const ripgrepPkg = `@vscode/ripgrep-${process.platform}-${process.arch}`
const rg = join(root, 'node_modules', ripgrepPkg, 'bin', process.platform === 'win32' ? 'rg.exe' : 'rg')
const rgVersion = execFileSync(rg, ['--version'], { encoding: 'utf8' })
const version = (re) => {
  const m = re.exec(rgVersion)
  if (!m) throw new Error(`${re} not found in the output of rg --version:\n${rgVersion}`)
  return m[1]
}
const fixed = [
  { name: 'ripgrep', version: version(/^ripgrep (\S+)/), license: 'MIT OR Unlicense', url: 'https://github.com/BurntSushi/ripgrep', note: RIPGREP_NOTE, text: RIPGREP_LICENSE },
  { name: 'PCRE2', version: version(/PCRE2 (\S+) is available/), license: 'BSD-3-Clause WITH PCRE2-exception', url: 'https://github.com/PCRE2Project/pcre2', text: PCRE2_LICENSE },
]
// the full Apache License 2.0 text, from a package that ships it
const apache = readFileSync(join(root, 'node_modules/mathjax/LICENSE'), 'utf8').replace(/\r\n/g, '\n').trimEnd()
if (!/^\s*Apache License\s+Version 2\.0, January 2004\b/.test(apache) || !apache.includes('END OF TERMS AND CONDITIONS'))
  throw new Error('node_modules/mathjax/LICENSE is no longer the Apache License 2.0 text')
fixed.push({ name: 'Material Symbols (application icon)', version: '', license: 'Apache-2.0', url: 'https://github.com/google/material-design-icons', note: ICON_NOTE, text: apache })
for (const e of fixed) entries.set(e.name, e)

const list = [...entries.values()].sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version))
const out = [
  'THIRD-PARTY SOFTWARE NOTICES AND LICENSES',
  '',
  'blattwerk itself is licensed under the MIT License (see LICENSE). Its packages contain the',
  'following third-party software. This file is generated by scripts/licenses.mjs.',
  '',
  'Electron also ships the licenses of Chromium and its components in LICENSES.chromium.html',
  'next to the executable.',
  '',
  'Search in Files runs the bundled ripgrep executable; see the entries ripgrep and PCRE2.',
  '',
  'Note on GPL licensed data: the German spell check dictionary (dictionary-de) is licensed',
  'under the GPL. It is shipped as a separate, unmodified data file; see its entry below.',
  '',
]
for (const e of list) {
  out.push(RULE, `${e.name} ${e.version}`.trim(), `License: ${e.license}`)
  if (e.url) out.push(`Source: ${e.url}`)
  const note = DATA_NOTES[e.name] ?? NOTES[e.name] ?? e.note
  if (note) out.push('', note)
  out.push('', e.text || `The package ships no license file; it is licensed under ${e.license} according to its package.json.`, '')
}
writeFileSync(join(root, 'THIRD_PARTY_LICENSES'), out.join('\n'))
console.log(`THIRD_PARTY_LICENSES: ${list.length} packages`)
