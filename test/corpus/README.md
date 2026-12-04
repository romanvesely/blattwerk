# Test corpus

Hand-written Markdown files used for the round trip tests (open, save, byte comparison of unchanged blocks) and as material for the export, mode, search and theme tests. The documents themselves are written in German on purpose: umlauts and other non-ASCII text must survive unchanged.

| File | Content |
|---|---|
| `01-basics.md` | paragraphs, headings 1 to 6, bold/italic/code/strikethrough, quote, rule variants |
| `02-lists.md` | bullet and ordered lists, markers, tasks, loose lists, blocks inside an item |
| `03-tables.md` | alignment, escaped pipes, inline markup in cells, empty cells |
| `04-code.md` | fences (``` and ~~~), many languages, nested fence, indented code |
| `05-math.md` | inline, block, `math` fence, matrices, error case, `\(…\)` |
| `06-diagrams.md` | Mermaid (three kinds), sequence, flowchart, error case |
| `07-links-images.md` | inline, reference and auto links, anchors, local files, images (present/missing/reference/as link/HTML) |
| `08-html.md` | inline HTML, HTML blocks, comments, `details`, script |
| `09-yaml-toc-footnotes.md` | YAML front matter, `[TOC]`, footnotes (simple, named, long, repeated) |
| `10-extensions.md` | superscript/subscript, highlight, emoji (shortcodes and direct), tags, alerts |
| `11-edge-cases.md` | escapes, `*`/`_` variants, nested quotes and lists, markers, hard breaks, blank lines, setext, tabs, Unicode, a long line, untidy tables, no final line break |
| `11b-crlf.md` | the same patterns with real CRLF line endings |
| `12-overview.md` | a short tour of most features in one document |
| `images/` | three small PNGs (`rose`, `lilac`, `purple`) |

`07-links-images.md` refers to the images as `bilder/rosa.png`, `bilder/flieder.png` and `bilder/lila.png`; tests that need them copy `images/` into a `bilder/` folder under those names. The sidebar performance test builds a folder of 500 files with `scripts/large-folder.py TARGET`, outside the repository (not under `/tmp`).
