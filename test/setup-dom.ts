// jsdom has no layout: CodeMirror 5 measures text through ranges. Empty rectangles are enough.
if (typeof document !== 'undefined' && typeof Range !== 'undefined') {
  const rect = () => ({ x: 0, y: 0, width: 0, height: 0, top: 0, left: 0, right: 0, bottom: 0, toJSON() {} }) as DOMRect
  const rects = () => Object.assign([], { item: () => null }) as unknown as DOMRectList
  Range.prototype.getBoundingClientRect ??= rect
  Range.prototype.getClientRects ??= rects
}
