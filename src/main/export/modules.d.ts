// markdown-it plugins without own types (markdown-it 15 brings its own, the @types packages clash with them)
declare module 'markdown-it-footnote' {
  const plugin: (md: import('markdown-it').MarkdownIt) => void
  export default plugin
}
declare module 'markdown-it-mark' {
  const plugin: (md: import('markdown-it').MarkdownIt) => void
  export default plugin
}
declare module 'markdown-it-sub' {
  const plugin: (md: import('markdown-it').MarkdownIt) => void
  export default plugin
}
declare module 'markdown-it-sup' {
  const plugin: (md: import('markdown-it').MarkdownIt) => void
  export default plugin
}
declare module 'markdown-it-emoji' {
  export const full: (md: import('markdown-it').MarkdownIt, options?: { shortcuts?: Record<string, string | string[]> }) => void
}
declare module 'markdown-it-emoji/lib/data/full.mjs' {
  const names: Record<string, string>
  export default names
}
declare module '*.html?raw' {
  const text: string
  export default text
}
declare module '*.css?raw' {
  const text: string
  export default text
}
