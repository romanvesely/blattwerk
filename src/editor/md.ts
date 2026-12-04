import MarkdownIt from 'markdown-it'
import { linkifyWww } from './linkify-www'
import { mathPlugin } from './nodes/math-rule'
import { footnoteDefRule, frontMatterRule } from './nodes/rules'
import { atxHeading, HEADING_ALT } from './nodes/heading-rule'
import { prefs } from './nodes/options'

/** The one markdown-it configuration used for blocks and as reference for inline parsing. */
export const md = new MarkdownIt('commonmark').enable(['table', 'strikethrough']).use(mathPlugin)

// the editor's own blocks: YAML front matter, footnote definitions (they interrupt a paragraph)
md.block.ruler.before('table', 'front_matter', frontMatterRule)
md.block.ruler.before('reference', 'footnote_def', footnoteDefRule, { alt: ['paragraph', 'reference'] })
// `#Title` without a blank is a heading unless strict
md.block.ruler.at('heading', atxHeading(() => prefs.markdown.strict), { alt: HEADING_ALT })
// bare `www.` addresses
linkifyWww(md)
