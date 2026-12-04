// Where blattwerk keeps its own files: settings, themes, drafts, the learned words, the cache.
//
//   Linux:   XDG folders, $XDG_CONFIG_HOME/blattwerk (~/.config/blattwerk) and
//            $XDG_CACHE_HOME/blattwerk (~/.cache/blattwerk)
//   macOS:   the application folder (~/Library/Application Support/blattwerk) and
//            ~/Library/Caches/blattwerk
//   Windows: the application folder (%APPDATA%\blattwerk) and %LOCALAPPDATA%\blattwerk\Cache
//
// BLATTWERK_CONFIG_DIR overrides the settings folder on every system (tests).

import { app } from 'electron'
import { homedir } from 'node:os'
import { posix, win32 } from 'node:path'

export interface System {
  platform: NodeJS.Platform
  env: Record<string, string | undefined>
  home: string
  /** Electron's app.getPath('userData'); asked for only on macOS and Windows */
  userData: () => string
}

export interface AppDirs {
  config: string
  cache: string
}

export function appDirs(s: System): AppDirs {
  const { env } = s
  if (s.platform === 'darwin') {
    return { config: env.BLATTWERK_CONFIG_DIR || s.userData(), cache: posix.join(s.home, 'Library', 'Caches', 'blattwerk') }
  }
  if (s.platform === 'win32') {
    const local = env.LOCALAPPDATA || win32.join(s.home, 'AppData', 'Local')
    return { config: env.BLATTWERK_CONFIG_DIR || s.userData(), cache: win32.join(local, 'blattwerk', 'Cache') }
  }
  return {
    config: env.BLATTWERK_CONFIG_DIR || posix.join(env.XDG_CONFIG_HOME || posix.join(s.home, '.config'), 'blattwerk'),
    cache: posix.join(env.XDG_CACHE_HOME || posix.join(s.home, '.cache'), 'blattwerk'),
  }
}

const system = (): System => ({ platform: process.platform, env: process.env, home: homedir(), userData: () => app.getPath('userData') })

/** Folder of settings.json, conf.user.json, themes/, drafts/, dictionary.txt, images/. */
export const configDir = () => appDirs(system()).config
/** Folder for temporary files that may get big (export pages). */
export const cacheDir = () => appDirs(system()).cache
