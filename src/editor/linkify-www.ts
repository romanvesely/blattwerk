// `www.…` without a scheme counts as an address (like GFM's autolink extension), while other
// bare domains do not (`file.md` stays text). Used by the editor and the export.

type MarkdownIt = InstanceType<typeof import('markdown-it').default>

/** Address characters after `www.` up to a blank or `<`; trailing punctuation does not count. */
const TAIL = /^[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+(?:[/?#][^\s<]*)?/

export function linkifyWww(md: MarkdownIt) {
  md.linkify.add('www.', {
    validate(text: string, pos: number) {
      const m = TAIL.exec(text.slice(pos))
      if (!m) return 0
      let s = m[0]
      // like GFM: no trailing punctuation, no unbalanced closing parenthesis
      for (;;) {
        const last = s[s.length - 1]
        if (/[?!.,:*_~'"]/.test(last)) s = s.slice(0, -1)
        else if (last === ')' && (s.match(/\(/g)?.length ?? 0) < (s.match(/\)/g)?.length ?? 0)) s = s.slice(0, -1)
        else break
      }
      return s.length
    },
    normalize(match: { url: string }) {
      match.url = 'http://' + match.url
    },
  })
}
