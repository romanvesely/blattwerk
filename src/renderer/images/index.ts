// Images in the window: drop and paste, the file dialog, the context menu on an image,
// actions on all images, the uploader, and references that follow a moved `${filename}.assets`.
// File work happens in the main process (src/main/images); this side edits the text.

import { TextSelection } from 'prosemirror-state'
import type { Editor } from '../../editor/editor'
import type { BlattwerkApi } from '../../preload/preload'
import type { DocYaml, InsertItem } from '../../main/images'
import { allImages, imageAt, reloadImages, type FoundImage } from '../../editor/nodes/image'
import { newImage, plainDest, setZoom, styleZoom, toggleSyntax, withDest, yamlValue } from '../../editor/nodes/image-syntax'
import { liveRefs } from '../../editor/nodes/footnote'
import { showMenu, type MenuEntry } from '../sidebar/dom'
import { dialog, toast } from './dialog'
import { plural, t } from '../../i18n'
import { baseName, dirName, isAbsolutePath, relativeTo } from '../../platform'
import './images.css'

const IMAGE_EXT = /\.(png|jpe?g|gif|webp|svg|bmp|avif|ico|tiff?)$/i
const VIDEO_EXT = /\.(mp4|webm|ogv|mov|m4v)$/i
const ZOOMS = [33, 50, 67, 100, 150]

export interface ImagesHost {
  /** save like Ctrl+S / Ctrl+Shift+S; resolves with the path or null */
  save(saveAs: boolean): Promise<string | null>
}

export interface Images {
  handleCommand(cmd: string): boolean
  /** for scripted checks: insert files or URLs at the cursor */
  insert(items: InsertItem[]): Promise<boolean>
  transferAll(mode: 'copy' | 'move', dir: string | null): Promise<void>
  uploadAll(confirmed?: boolean): Promise<void>
}

export function initImages(editor: Editor, api: BlattwerkApi, host: ImagesHost): Images {
  const images = api.images
  const view = editor.view
  const write = view.dom as HTMLElement

  const yaml = (): DocYaml => {
    const src = editor.markdown()
    return { copyTo: yamlValue(src, 'typora-copy-images-to'), rootUrl: yamlValue(src, 'typora-root-url') }
  }
  const syntax = () => api.prefs.current().markdown.imageSyntax
  const refs = () => liveRefs(view.state.doc, editor.session.refs)

  /** Inserts the images (each in its own paragraph after the first) at `pos`. */
  function put(texts: string[], pos: number) {
    let tr = view.state.tr
    let at = Math.min(pos, tr.doc.content.size)
    const $at = tr.doc.resolve(at)
    if (!$at.parent.isTextblock || $at.parent.type.spec.code) {
      const sel = TextSelection.near($at)
      at = sel.from
    }
    texts.forEach((t, i) => {
      if (i > 0) {
        tr = tr.split(at)
        at += 2
      }
      tr = tr.insertText(t, at)
      at += t.length
    })
    tr.setSelection(TextSelection.create(tr.doc, at))
    view.dispatch(tr.scrollIntoView())
    view.focus()
  }

  async function insert(items: InsertItem[], pos = view.state.selection.from, video: boolean[] = []): Promise<boolean> {
    if (!items.length) return false
    let choice: 'createDir' | 'noCopy' | null = null
    for (let round = 0; round < 3; round++) {
      const r = await images.insert(items, yaml(), choice)
      if (r.status === 'ok') {
        put(
          r.images.map((im, i) => (video[i] ? `<video src="${plainDest({ kind: 'md', dest: im.dest, alt: '', title: '', attrs: [] }).replace(/"/g, '&quot;')}"></video>` : newImage(im.dest, im.alt, syntax()))),
          pos,
        )
        if (r.notice) toast(r.notice)
        return true
      }
      if (r.status === 'error') {
        toast(r.message, true)
        return false
      }
      if (r.status === 'needSave') {
        const a = await dialog({
          title: t('renderer.images.saveFirstTitle'),
          text: t('renderer.images.saveFirstText', { folder: r.folder }),
          buttons: [t('renderer.images.cancel'), t('renderer.images.insertWithoutCopy'), t('renderer.images.save')],
        })
        if (a.button === 2) {
          if (!(await host.save(true))) return false
        } else if (a.button === 1) choice = 'noCopy'
        else return false
      } else if (r.status === 'askDir') {
        const a = await dialog({
          id: 'image-create-folder-confirm',
          title: t('renderer.images.createFolderTitle'),
          text: t('renderer.images.createFolderText', { dir: r.dir }),
          buttons: [t('renderer.images.cancel'), t('renderer.images.createFolderContinue')],
        })
        if (a.button !== 1) return false
        choice = 'createDir'
      }
    }
    return false
  }

  // ---- drop and paste ----
  function itemsFrom(dt: DataTransfer): { items: InsertItem[]; video: boolean[]; files: File[] } {
    const items: InsertItem[] = []
    const video: boolean[] = []
    const files: File[] = []
    for (const f of Array.from(dt.files)) {
      const isMedia = f.type.startsWith('image/') || f.type.startsWith('video/') || IMAGE_EXT.test(f.name) || VIDEO_EXT.test(f.name)
      if (!isMedia) continue
      const path = images.pathOf(f)
      if (path) {
        items.push({ kind: 'path', path })
        video.push(VIDEO_EXT.test(path))
      } else files.push(f)
    }
    if (!items.length && !files.length) {
      // file managers and browsers also send a URI list
      for (const line of (dt.getData('text/uri-list') || '').split(/\r?\n/)) {
        const u = line.trim()
        if (!u || u.startsWith('#')) continue
        if (!IMAGE_EXT.test(u.replace(/[?#].*$/, '')) && !VIDEO_EXT.test(u)) continue
        if (/^file:/i.test(u)) items.push({ kind: 'path', path: decodeURIComponent(new URL(u).pathname) })
        else if (/^https?:/i.test(u)) items.push({ kind: 'url', url: u })
        else continue
        video.push(VIDEO_EXT.test(u))
      }
    }
    return { items, video, files }
  }

  async function withData(items: InsertItem[], video: boolean[], files: File[]) {
    for (const f of files) {
      // pasted pixels arrive as "image.png": the main process names them
      const generic = /^image\.(png|jpe?g|gif|webp|bmp)$/i.test(f.name)
      items.push({ kind: 'data', name: generic ? '' : f.name, mime: f.type || 'image/png', bytes: new Uint8Array(await f.arrayBuffer()) })
      video.push(f.type.startsWith('video/'))
    }
  }

  write.addEventListener(
    'dragover',
    (e) => {
      if (e.dataTransfer?.types.includes('Files') || e.dataTransfer?.types.includes('text/uri-list')) e.preventDefault()
    },
    true,
  )
  write.addEventListener(
    'drop',
    async (e) => {
      const dt = e.dataTransfer
      if (!dt) return
      const { items, video, files } = itemsFrom(dt)
      if (!items.length && !files.length) return
      e.preventDefault()
      e.stopPropagation()
      const at = view.posAtCoords({ left: e.clientX, top: e.clientY })?.pos ?? view.state.selection.from
      await withData(items, video, files)
      await insert(items, at, video)
    },
    true,
  )
  write.addEventListener(
    'paste',
    async (e) => {
      const dt = e.clipboardData
      if (!dt || !dt.files.length) return
      const { items, video, files } = itemsFrom(dt)
      if (!items.length && !files.length) return
      e.preventDefault()
      e.stopImmediatePropagation()
      const at = view.state.selection.from
      await withData(items, video, files)
      await insert(items, at, video)
    },
    true,
  )

  // ---- one image: context menu ----
  const replace = (im: FoundImage, text: string | null) => {
    if (text === null || text === im.text) return
    view.dispatch(view.state.tr.insertText(text, im.from, im.to))
  }
  const removeImage = (im: FoundImage) => view.dispatch(view.state.tr.delete(im.from, im.to))

  async function contextMenu(e: MouseEvent, im: FoundImage) {
    const p = im.parts
    const y = yaml()
    const local = p ? await images.op({ op: 'path', dest: p.dest }, y) : null
    const file = local?.ok && local.dest && isAbsolutePath(local.dest) ? local.dest : null
    const online = !!p && /^(https?:)?\/\//i.test(plainDest(p))
    const ruleDir = await images.ruleDir(y)
    const ruleName = ruleDir ? baseName(ruleDir) : ''
    const inRule = !!(file && ruleDir && dirName(file) === ruleDir)
    const zoom = p?.kind === 'html' ? Math.round((styleZoom(p.attrs.find(([k]) => k === 'style')?.[1]) ?? 1) * 100) : 100
    const uploader = api.prefs.current().image.uploader !== 'none'
    const run = async (o: Parameters<typeof images.op>[0], after?: (dest?: string) => void) => {
      const r = await images.op(o, yaml())
      if (!r.ok) {
        if (r.error) toast(r.error, true)
        return
      }
      after?.(r.dest)
    }
    const setDest = (d?: string) => {
      if (!d) return
      const cur = imageAt(view.state.doc, im.from, refs())
      if (cur) replace(cur, withDest(cur.text, d))
    }
    const entries: MenuEntry[] = []
    if (p && !im.ref) {
      entries.push(
        {
          label: t('renderer.images.renameOrMove'),
          key: 'rename',
          disabled: !file,
          action: async () => {
            const docDir = await images.docDir()
            const rel = (file && docDir && relativeTo(file, docDir)) || (file ?? '')
            const a = await dialog({ title: t('renderer.images.renameTitle'), text: t('renderer.images.renameText'), input: rel, buttons: [t('renderer.images.cancel'), t('renderer.images.apply')] })
            if (a.button === 1 && a.value.trim() && a.value.trim() !== rel) run({ op: 'rename', dest: p.dest, to: a.value.trim() }, setDest)
          },
        },
        ...(ruleDir && !inRule
          ? [
              { label: t('renderer.images.moveToRule', { name: ruleName }), key: 'moveRule', disabled: !file, action: () => run({ op: 'moveTo', dest: p.dest, dir: ruleDir }, setDest) },
              { label: t('renderer.images.copyToRule', { name: ruleName }), key: 'copyRule', action: () => run({ op: 'copyTo', dest: p.dest, dir: ruleDir }, setDest) },
            ]
          : []),
        { label: t('renderer.images.copyTo'), key: 'copyTo', action: () => run({ op: 'copyTo', dest: p.dest, dir: null }, setDest) },
        ...(uploader
          ? [{
              label: t('renderer.images.upload'), key: 'upload', disabled: !file,
              action: async () => {
                toast(t('renderer.images.uploading'))
                const r = await images.uploadAll([p.dest], yaml())
                if (!r.ok) return toast(r.error ?? t('renderer.images.uploadFailed'), true)
                setDest(r.map[p.dest])
                toast(t('renderer.images.uploaded'))
              },
            }]
          : []),
        'divider',
        { label: p.kind === 'md' ? t('renderer.images.writeHtml') : t('renderer.images.writeMarkdown'), key: 'toggle', action: () => replace(im, toggleSyntax(im.text)) },
        ...ZOOMS.map((z) => ({ label: z === 100 ? t('renderer.images.originalSize') : t('renderer.images.zoom', { n: z }), key: 'zoom' + z, checked: z === zoom, action: () => replace(im, setZoom(im.text, z === 100 ? null : z)) })),
        'divider',
        { label: t('renderer.images.showInFolder'), key: 'show', disabled: !file, action: () => run({ op: 'show', dest: p.dest }) },
        { label: t('renderer.images.openInBrowser'), key: 'browser', disabled: !file && !online, action: () => run({ op: 'browser', dest: p.dest }) },
        { label: t('renderer.images.copyContent'), key: 'copyContent', action: () => run({ op: 'copyContent', dest: p.dest }, () => toast(t('renderer.images.copied'))) },
        { label: t('renderer.images.copyPath'), key: 'copyPath', action: () => navigator.clipboard.writeText(file ?? plainDest(p)).catch(() => {}) },
        'divider',
        { label: t('renderer.images.remove'), key: 'remove', action: () => removeImage(im) },
        {
          label: t('renderer.images.trash'), key: 'trash', disabled: !file,
          action: async () => {
            const a = await dialog({ title: t('renderer.images.trashTitle'), text: t('renderer.images.trashText', { file: file ?? '' }), buttons: [t('renderer.images.cancel'), t('renderer.images.delete')] })
            if (a.button === 1) run({ op: 'trash', dest: p.dest }, () => removeImage(im))
          },
        },
        'divider',
      )
    }
    entries.push({ label: t('renderer.images.reloadAll'), key: 'reloadAll', action: () => reloadImages() })
    showMenu(e.clientX, e.clientY, entries, 'bw-image-menu')
  }

  write.addEventListener('contextmenu', (e) => {
    const t = (e.target as HTMLElement).closest?.('.md-image')
    if (!t || !write.contains(t)) return
    let pos: number
    try {
      pos = view.posAtDOM(t, 0)
    } catch {
      return
    }
    const im = imageAt(view.state.doc, pos, refs())
    if (!im) return
    e.preventDefault()
    e.stopPropagation()
    contextMenu(e, im)
  })

  // ---- all images ----
  function rewriteAll(map: Record<string, string>) {
    let tr = view.state.tr
    for (const im of allImages(view.state.doc, refs()).reverse()) {
      const d = im.parts && map[im.parts.dest]
      if (!d) continue
      const t = withDest(im.text, d)
      if (t && t !== im.text) tr = tr.insertText(t, im.from, im.to)
    }
    if (tr.docChanged) view.dispatch(tr)
  }
  const dests = () => allImages(view.state.doc, refs()).flatMap((im) => (im.parts ? [im.parts.dest] : []))

  async function transferAll(mode: 'copy' | 'move', dir: string | null) {
    const list = dests()
    if (!list.length) return toast(t('renderer.images.none'))
    const r = await images.transferAll(list, mode, dir, yaml())
    if (!r.ok) return
    rewriteAll(r.map)
    if (r.errors?.length) toast(r.errors.join('\n'), true)
    else toast(t(mode === 'move' ? 'renderer.images.movedAll' : 'renderer.images.copiedAll', { dir: r.dir ?? '' }))
  }

  async function uploadAll(confirmed = false) {
    if (api.prefs.current().image.uploader === 'none') return toast(t('renderer.images.noUploader'), true)
    if (!confirmed) {
      const a = await dialog({
        title: t('renderer.images.uploadAllTitle'),
        text: t('renderer.images.uploadAllText'),
        buttons: [t('renderer.images.cancel'), t('renderer.images.upload')],
      })
      if (a.button !== 1) return
    }
    toast(t('renderer.images.uploading'))
    const r = await images.uploadAll(dests(), yaml())
    if (!r.ok) return toast(r.error ?? t('renderer.images.uploadFailed'), true)
    rewriteAll(r.map)
    toast(plural('renderer.images.uploadedCount', Object.keys(r.map).length))
  }

  async function insertSyntax() {
    let url = ''
    try {
      const t = (await navigator.clipboard.readText()).trim()
      if (/^(https?:\/\/|file:\/\/|\/|\.\.?\/)\S+$/i.test(t) && !t.includes('\n')) url = t
    } catch {
      /* no clipboard access */
    }
    const { from, to } = view.state.selection
    const text = `![](${url})`
    const tr = view.state.tr.insertText(text, from, to)
    // with an address the cursor goes to the alt text, else into the parentheses
    tr.setSelection(TextSelection.create(tr.doc, from + (url ? 2 : text.length - 1)))
    view.dispatch(tr)
    view.focus()
  }

  // ---- the ${filename}.assets folder followed its document ----
  images.onAssetsMoved(async ({ from, to }) => {
    const wasDirty = editor.dirty()
    const enc = (s: string) => s.replace(/[ "%<>\\^`{|}()#?]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0'))
    let tr = view.state.tr
    for (const im of allImages(view.state.doc, refs()).reverse()) {
      if (!im.parts) continue
      const d = im.parts.dest
      let next: string | null = null
      for (const [a, b] of [[from, to], [enc(from), enc(to)]]) {
        const m = new RegExp(`^(<?(?:\\./)?)${a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/`).exec(d)
        if (m) {
          next = m[1] + b + '/' + d.slice(m[0].length)
          break
        }
      }
      const t = next && withDest(im.text, next)
      if (t && t !== im.text) tr = tr.insertText(t, im.from, im.to)
    }
    if (!tr.docChanged) return
    view.dispatch(tr)
    if (!wasDirty) await host.save(false)
  })

  return {
    handleCommand(cmd) {
      switch (cmd) {
        case 'image:insertFiles':
          images.chooseFiles().then((paths) => insert(paths.map((path) => ({ kind: 'path', path })), undefined, paths.map((p) => VIDEO_EXT.test(p))))
          return true
        case 'image:insertSyntax':
          insertSyntax()
          return true
        case 'image:copyAll':
          transferAll('copy', null)
          return true
        case 'image:moveAll':
          transferAll('move', null)
          return true
        case 'image:reloadAll':
          reloadImages()
          return true
        case 'image:uploadAll':
          uploadAll()
          return true
      }
      return false
    },
    insert: (items) => insert(items),
    transferAll,
    uploadAll,
  }
}
