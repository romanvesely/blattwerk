// Turns spans from parseInline into markdown-it tokens and renders them with
// markdown-it's own renderer. Used to compare our tokenizer with markdown-it.

import type { InlineSpan } from './inline'
import { md } from './md'

type Token = InstanceType<ReturnType<typeof tokenClass>>
function tokenClass() {
  return new md.core.State('', md, {}).Token
}
const TokenCls = tokenClass()

function tok(type: string, tag: string, nesting: 1 | 0 | -1, content = ''): Token {
  const t = new TokenCls(type, tag, nesting)
  t.content = content
  return t
}

const PAIR_TAG: Partial<Record<InlineSpan['kind'], string>> = { strong: 'strong', em: 'em', strike: 's', mark: 'mark' }
const UNESCAPE = /\\([ \\!"#$%&'()*+,./:;<=>?@[\]^_`{|}~-])/g

/** `linkify`: the reference links bare addresses (markdown-it's linkify option). */
export function spansToTokens(src: string, from: number, to: number, spans: InlineSpan[], linkify = !!md.options.linkify): Token[] {
  const out: Token[] = []
  let at = from
  const text = (a: number, b: number) => {
    if (b > a) out.push(tok('text', '', 0, src.slice(a, b)))
  }
  for (const s of spans) {
    text(at, s.from)
    at = s.to
    const inner = () => spansToTokens(src, s.open[1], s.close[0], s.children, linkify)
    const tag = PAIR_TAG[s.kind]
    if (tag) {
      out.push(tok(`${tag}_open`, tag, 1), ...inner(), tok(`${tag}_close`, tag, -1))
      continue
    }
    switch (s.kind) {
      case 'code':
        out.push(tok('code_inline', 'code', 0, s.text))
        break
      case 'escape':
      case 'entity':
        out.push(tok('text', '', 0, s.text))
        break
      case 'html':
        out.push(tok('html_inline', '', 0, src.slice(s.from, s.to)))
        break
      case 'sub':
      case 'sup':
        out.push(tok(`${s.kind}_open`, s.kind, 1), tok('text', '', 0, src.slice(s.open[1], s.close[0]).replace(UNESCAPE, '$1')), tok(`${s.kind}_close`, s.kind, -1))
        break
      case 'url': {
        // the reference markdown-it links bare addresses only with its linkify option
        if (!linkify) {
          out.push(tok('text', '', 0, src.slice(s.from, s.to)))
          break
        }
        const o = tok('link_open', 'a', 1)
        o.attrs = [['href', s.href!]]
        out.push(o, tok('text', '', 0, s.text), tok('link_close', 'a', -1))
        break
      }
      case 'emoji':
        // the reference markdown-it has no emoji rule: the short code is text there
        out.push(tok('text', '', 0, src.slice(s.from, s.to)))
        break
      case 'hardbreak':
      case 'softbreak':
        out.push(tok(s.kind, 'br', 0))
        break
      case 'autolink': {
        const o = tok('link_open', 'a', 1)
        o.attrs = [['href', s.href!]]
        out.push(o, tok('text', '', 0, s.text), tok('link_close', 'a', -1))
        break
      }
      case 'link': {
        const o = tok('link_open', 'a', 1)
        o.attrs = [['href', s.href!]]
        if (s.title) o.attrs.push(['title', s.title])
        out.push(o, ...inner(), tok('link_close', 'a', -1))
        break
      }
      case 'image': {
        const t = tok('image', 'img', 0)
        t.attrs = [['src', s.href!], ['alt', '']]
        if (s.title) t.attrs.push(['title', s.title])
        t.children = inner()
        out.push(t)
        break
      }
    }
  }
  text(at, to)
  return out
}

export function spansToHtml(src: string, from: number, to: number, spans: InlineSpan[]): string {
  return md.renderer.renderInline(spansToTokens(src, from, to, spans), md.options, {})
}
