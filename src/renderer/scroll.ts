// The element that scrolls the document. With the unibody title bar it is the content wrapper
// below the bar (so the scroll bar does not run past the window buttons), else the page.

export function scroller(): Element {
  const content = document.body.classList.contains('bw-unibody') ? document.querySelector('body > content') : null
  return content ?? document.scrollingElement ?? document.documentElement
}

/** Top edge of the scrolled area in viewport pixels. */
export function scrollerTop(): number {
  const s = scroller()
  return s === document.scrollingElement ? 0 : s.getBoundingClientRect().top
}
