// @vitest-environment jsdom
// Image display in the editor: centred single image, <img> with size, finding images.
import { describe, it, expect } from 'vitest'
import { createEditor } from '../src/editor/editor'
import { allImages, imageAt } from '../src/editor/nodes/image'
import { liveRefs } from '../src/editor/nodes/footnote'

function setup(src: string) {
  document.body.innerHTML = '<content><div id="write"></div></content>'
  const write = document.getElementById('write')!
  return { ed: createEditor(write, src), write }
}

describe('Image display', () => {
  it('an image alone in a paragraph is marked, one inside text is not', () => {
    const { write } = setup('![a](x.png)\n\nText ![b](y.png)\n\n<img src="z.png" width="40">\n\n  ![c](w.png)  \n')
    const ps = [...write.querySelectorAll('p')]
    expect(ps.map((p) => p.classList.contains('md-image-only'))).toEqual([true, false, true])
  })
  it('<img> in text shows the picture with width and zoom', () => {
    const { write } = setup('Text <img src="z.png" width="40" alt="Z"> und <img src="q.png" style="zoom:50%;" />\n')
    const imgs = [...write.querySelectorAll<HTMLImageElement>('.md-image-preview img')]
    expect(imgs.map((i) => i.alt)).toEqual(['Z', ''])
    expect(imgs[0].style.width).toBe('40px')
    expect(imgs[1].style.getPropertyValue('zoom')).toBe('0.5')
    // the tag itself is source, hidden away from the cursor
    expect(write.querySelectorAll('.md-html-image').length).toBeGreaterThan(0)
  })
  it('Finding images in the document', () => {
    const { ed } = setup('[![l](a.png)](https://e.org) und <img src="b.png">\n\n![r][ref]\n\n[ref]: c.png\n')
    const all = allImages(ed.view.state.doc, liveRefs(ed.view.state.doc, ed.session.refs))
    expect(all.map((i) => [i.parts?.dest ?? null, i.ref])).toEqual([['a.png', false], ['b.png', false], [null, true]])
    const first = all[0]
    expect(imageAt(ed.view.state.doc, first.to)?.text).toBe('![l](a.png)')
  })
  it('bytes stay the same on load', () => {
    const src = '![a](x.png)\n\nText <img src="z.png" width="40">\n'
    expect(setup(src).ed.markdown()).toBe(src)
  })
})
