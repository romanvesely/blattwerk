# Changelog

All notable changes to blattwerk are listed here. Versions follow [Semantic Versioning](https://semver.org).

## 0.1.0

First public version.

- WYSIWYG editing of Markdown files: formatting appears while typing, Markdown symbols unfold at the cursor, unchanged blocks are saved byte for byte.
- Blocks: tables, code blocks with syntax highlighting, math with MathJax, Mermaid, flowchart and sequence diagrams, task lists, footnotes, alert boxes, YAML front matter, table of contents, HTML blocks.
- Modes: source code, focus, typewriter and read-only.
- Sidebar with outline, file list and file tree; quick open; find and replace; search in files (with ripgrep).
- Images: insert, drop and paste, copy rules per folder, rename, move and delete, upload through PicGo-Core or a custom command.
- Export to PDF, HTML and PNG; with Pandoc further export formats and import.
- Light and dark theme, themes as plain CSS files, user CSS.
- Spell checking for English and German, emoji short codes, smart quotes and dashes.
- Drafts recovery, optional automatic saving, encoding detection, reload on outside changes.
- User interface in English and German.
- Custom keyboard shortcuts in `conf.user.json`.
- Command line: open files and folders, `--new`, `--reopen-file`.
- Packages for Linux (AppImage, tar.gz), macOS (dmg for Apple silicon and Intel) and Windows (installer, zip), not signed.
