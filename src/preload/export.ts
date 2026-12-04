// Bridge for the export settings window. Exposed as window.blattwerk.exportSettings.

import { ipcRenderer } from 'electron'
import type { ManageOp } from '../main/export/index'
import type { ExportEntry, ExportSettings } from '../main/export/settings'

export const exportApi = {
  load: (): Promise<{ settings: ExportSettings; templates: ExportEntry[]; themes: string[] }> => ipcRenderer.invoke('export:settings'),
  manage: (m: ManageOp): Promise<ExportSettings> => ipcRenderer.invoke('export:manage', m),
  choose: (kind: 'file' | 'folder', current: string): Promise<string | null> => ipcRenderer.invoke('export:choose', kind, current),
}
