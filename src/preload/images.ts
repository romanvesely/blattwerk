// Bridge for images. Exposed as window.blattwerk.images.

import { ipcRenderer, webUtils } from 'electron'
import type { DocYaml, ImageOp, InsertItem, InsertResult } from '../main/images'

export const imagesApi = {
  /** path of a dropped or pasted File; '' for files made in the page */
  pathOf: (f: File): string => {
    try {
      return webUtils.getPathForFile(f)
    } catch {
      return ''
    }
  },
  insert: (items: InsertItem[], yaml: DocYaml, choice: 'createDir' | 'noCopy' | null = null): Promise<InsertResult> =>
    ipcRenderer.invoke('images:insert', items, yaml, choice),
  chooseFiles: (): Promise<string[]> => ipcRenderer.invoke('images:chooseFiles'),
  op: (o: ImageOp, yaml: DocYaml): Promise<{ ok: boolean; dest?: string; error?: string }> => ipcRenderer.invoke('images:op', o, yaml),
  transferAll: (
    dests: string[],
    mode: 'copy' | 'move',
    dir: string | null,
    yaml: DocYaml,
  ): Promise<{ ok: boolean; map: Record<string, string>; dir?: string; errors?: string[] }> => ipcRenderer.invoke('images:transferAll', dests, mode, dir, yaml),
  uploadAll: (dests: string[], yaml: DocYaml): Promise<{ ok: boolean; map: Record<string, string>; error?: string }> =>
    ipcRenderer.invoke('images:uploadAll', dests, yaml),
  ruleDir: (yaml: DocYaml): Promise<string | null> => ipcRenderer.invoke('images:ruleDir', yaml),
  docDir: (): Promise<string | null> => ipcRenderer.invoke('images:docDir'),
  onAssetsMoved: (cb: (m: { from: string; to: string }) => void) => ipcRenderer.on('images:assetsMoved', (_e, m) => cb(m)),
}
