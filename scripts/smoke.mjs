// Smoke test of the packaged app (the unpacked folder electron-builder leaves in release/):
// opens a Markdown file, types, saves through the menu and compares the file; then searches a
// folder with the bundled ripgrep (rg is taken out of the PATH).
// Usage: node scripts/smoke.mjs [path to the executable]
// Linux: runs itself inside headless sway (scripts/headless.sh) without --ozone-platform, so it
// also checks that the app comes up on Wayland by itself (the headless session has no X display).
import { _electron } from '@playwright/test'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')

if (process.platform === 'linux' && !process.env.BLATTWERK_HEADLESS) {
  const r = spawnSync(join(root, 'scripts/headless.sh'), [process.execPath, ...process.argv.slice(1)], { stdio: 'inherit' })
  process.exit(r.status ?? 1)
}

function defaultExecutable() {
  const arm = process.arch === 'arm64'
  if (process.platform === 'win32') return join(root, 'release', arm ? 'win-arm64-unpacked' : 'win-unpacked', 'blattwerk.exe')
  if (process.platform === 'darwin') return join(root, 'release', arm ? 'mac-arm64' : 'mac', 'blattwerk.app/Contents/MacOS/blattwerk')
  return join(root, 'release', arm ? 'linux-arm64-unpacked' : 'linux-unpacked', 'blattwerk')
}

const executablePath = resolve(process.argv[2] ?? defaultExecutable())
const work = mkdtempSync(join(tmpdir(), 'blattwerk-smoke-'))
const config = join(work, 'config')
mkdirSync(config)
const file = join(work, 'smoke.md')
const original = '# Smoke test\n\nFirst line.\n'
const typed = ' Typed in the packaged app.'
writeFileSync(file, original)
const folder = join(work, 'notes')
mkdirSync(join(folder, 'sub'), { recursive: true })
writeFileSync(join(folder, 'sub', 'garden.md'), '# Garden\n\nThe marigold grows here.\n')
writeFileSync(join(folder, 'other.md'), 'Nothing to find.\n')

// no rg on the PATH: the search has to use the executable inside the package
const rgNames = process.platform === 'win32' ? ['rg.exe', 'rg.cmd', 'rg.bat'] : ['rg']
const path = (process.env.PATH ?? '').split(delimiter).filter((d) => d && !rgNames.some((n) => existsSync(join(d, n))))
const env = { ...process.env, PATH: path.join(delimiter), XDG_CONFIG_HOME: config, BLATTWERK_CONFIG_DIR: join(config, 'blattwerk') }
delete env.BLATTWERK_RG
for (const key of Object.keys(env)) if (key !== 'PATH' && key.toUpperCase() === 'PATH') delete env[key] // Windows: Path

const app = await _electron.launch({ executablePath, args: [file], env })
try {
  const page = await app.firstWindow()
  await page.waitForFunction(() => !!window.editor, null, { timeout: 30_000 })
  if ((await page.evaluate(() => window.editor.markdown())) !== original) throw new Error('editor content differs from the file')
  const theme = await page.evaluate(() => document.getElementById('theme_css')?.getAttribute('href') ?? '')
  if (!theme.includes('blattwerk')) throw new Error('bundled theme not loaded: ' + theme)

  await page.locator('#write p').last().click()
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowRight' : 'End')
  await page.keyboard.type(typed)
  await app.evaluate(({ Menu, BrowserWindow }) => {
    const item = Menu.getApplicationMenu()?.getMenuItemById('file-save')
    if (!item) throw new Error('menu item for saving is missing')
    item.click(undefined, BrowserWindow.getAllWindows()[0], undefined)
  })

  const expected = original.replace('First line.', 'First line.' + typed)
  let saved = ''
  for (let i = 0; i < 100 && saved !== expected; i++) {
    await new Promise((r) => setTimeout(r, 100))
    saved = readFileSync(file, 'utf8')
  }
  if (saved !== expected) throw new Error(`saved file differs:\n${JSON.stringify(saved)}\nexpected:\n${JSON.stringify(expected)}`)

  const found = await page.evaluate(async (dir) => {
    const files = window.blattwerk.files
    const r = await files.setFolder(dir)
    if (!r.ok) return { error: r.error }
    return files.search({ query: 'marigold', caseSensitive: false, wholeWord: false, regex: false })
  }, folder)
  const hit = found.files?.[0]
  if (found.error || found.total !== 1 || hit?.rel !== 'sub/garden.md' || hit.hits[0]?.line !== 3)
    throw new Error('search in files failed: ' + JSON.stringify(found))
  const version = await app.evaluate(({ app }) => app.getVersion())
  console.log(`smoke test passed: blattwerk ${version} (${process.platform}-${process.arch}) opened, edited and saved ${file}, found a word in ${folder}`)
} finally {
  await app.close().catch(() => {})
  rmSync(work, { recursive: true, force: true })
}
