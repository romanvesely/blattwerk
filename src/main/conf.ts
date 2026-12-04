// conf.user.json on disk: read (with defaults), open in the system editor, reset, watch.

import { shell } from 'electron'
import { existsSync, mkdirSync, readFileSync, renameSync, watch, writeFileSync, type FSWatcher } from 'node:fs'
import { join } from 'node:path'
import { configDir } from './app-dirs'
import { defaultConfText, readConf, setConfValue, type UserConf } from '../prefs/conf'

export const confPath = () => join(configDir(), 'conf.user.json')

let cached: UserConf | null = null

export function loadConf(): UserConf {
  const p = confPath()
  const { conf, error } = readConf(existsSync(p) ? readFileSync(p, 'utf8') : null)
  if (error) console.error(`conf.user.json unreadable (${error}), using the defaults`)
  cached = conf
  return conf
}

export const conf = () => cached ?? loadConf()

function writeDefault() {
  mkdirSync(configDir(), { recursive: true })
  const tmp = confPath() + '.tmp'
  writeFileSync(tmp, defaultConfText())
  renameSync(tmp, confPath())
}

export async function openConf() {
  if (!existsSync(confPath())) writeDefault()
  if (!process.env.BLATTWERK_HEADLESS) await shell.openPath(confPath())
}

/** Sets one top-level entry in the file (written first if missing), keeping the comments. */
export function setConf(key: keyof UserConf, value: boolean | number | string) {
  if (!existsSync(confPath())) writeDefault()
  const tmp = confPath() + '.tmp'
  writeFileSync(tmp, setConfValue(readFileSync(confPath(), 'utf8'), key, value))
  renameSync(tmp, confPath())
  loadConf()
}

/** Puts the default file back; the old one is kept as conf.user.json.bak. */
export function resetConf() {
  if (existsSync(confPath())) writeFileSync(confPath() + '.bak', readFileSync(confPath()))
  writeDefault()
  loadConf()
}

let watcher: FSWatcher | null = null
/** Calls `changed` after the file was written (key bindings and menu bar follow at once). */
export function watchConf(changed: () => void) {
  watcher?.close()
  mkdirSync(configDir(), { recursive: true })
  let t: NodeJS.Timeout | null = null
  watcher = watch(configDir(), (_ev, name) => {
    if (name !== 'conf.user.json') return
    if (t) clearTimeout(t)
    t = setTimeout(() => {
      loadConf()
      changed()
    }, 150)
  })
}
