// Bridge for diagram pictures: save as SVG/PNG, copy as picture. Exposed as window.blattwerk.diagram.

import { ipcRenderer } from 'electron'

export const diagramApi = {
  /** data: SVG text or a PNG data URL; returns the saved path or null (cancelled) */
  save: (kind: 'svg' | 'png', data: string, name: string): Promise<string | null> => ipcRenderer.invoke('diagram:save', kind, data, name),
  copyImage: (pngDataUrl: string): Promise<void> => ipcRenderer.invoke('diagram:copy', pngDataUrl),
}
