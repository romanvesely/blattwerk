# blattwerk

A WYSIWYG Markdown editor for Linux, macOS and Windows: you write in a formatted document, and the file on disk stays plain Markdown.

![blattwerk in use](docs/images/demo.gif)

![The editor with the light theme](docs/images/hero-light.png)

![The editor with the dark theme](docs/images/hero-dark.png)

## Download

Packages for version 0.1.0 are on the [releases page](https://github.com/romanvesely/blattwerk/releases/latest).

| System | File |
| --- | --- |
| Linux (x64), AppImage | [`blattwerk-0.1.0-linux-x64.AppImage`](https://github.com/romanvesely/blattwerk/releases/latest) |
| Linux (x64), archive | [`blattwerk-0.1.0-linux-x64.tar.gz`](https://github.com/romanvesely/blattwerk/releases/latest) |
| macOS (Apple silicon) | [`blattwerk-0.1.0-mac-arm64.dmg`](https://github.com/romanvesely/blattwerk/releases/latest) |
| macOS (Intel) | [`blattwerk-0.1.0-mac-x64.dmg`](https://github.com/romanvesely/blattwerk/releases/latest) |
| Windows (x64), installer | [`blattwerk-0.1.0-win-x64.exe`](https://github.com/romanvesely/blattwerk/releases/latest) |
| Windows (x64), portable zip | [`blattwerk-0.1.0-win-x64.zip`](https://github.com/romanvesely/blattwerk/releases/latest) |

`SHA256SUMS` on the same page lists the checksums. There is no automatic update; new versions appear on the releases page.

## First start

The packages are not signed with a developer certificate, so each system warns on the first start.

**macOS.** Open the `.dmg` and drag blattwerk into Applications. On the first start macOS refuses to open it. Open System Settings → Privacy & Security, scroll down to the message about blattwerk and click "Open Anyway", then confirm. Alternatively remove the quarantine flag in a terminal:

```sh
xattr -cr /Applications/blattwerk.app
```

**Windows.** SmartScreen shows "Windows protected your PC". Click "More info", then "Run anyway". The installer and the zip both work this way.

**Linux.** Make the AppImage executable and start it:

```sh
chmod +x blattwerk-0.1.0-linux-x64.AppImage
./blattwerk-0.1.0-linux-x64.AppImage
```

Or extract the `tar.gz` archive and run `blattwerk` inside it.

## Highlights

- One view for writing and reading: formatting appears as you type, Markdown symbols show only where the cursor is.
- Tables, code blocks with syntax highlighting, math (MathJax), diagrams (Mermaid, flowchart, sequence), task lists, footnotes and alert boxes.
- Source code mode, focus mode, typewriter mode and read-only mode.
- Sidebar with outline, file list or file tree, quick open and search across files.
- Export to PDF, HTML and PNG without extra software; more formats and import through Pandoc.
- Themes are plain CSS files; light and dark mode follow the system.
- Two window styles: Unibody with a slim title bar of its own, or Classic with the system frame and a menu bar.
- English and German user interface.
- Unchanged parts of a document are written back exactly as they were read.

## Writing

Markdown is turned into formatting while you type: `## ` starts a heading, `- ` a list, `**bold**` becomes bold. The Markdown symbols of the block or span under the cursor unfold, so you can edit them directly; elsewhere they stay hidden. A floating toolbar (View → Toolbar) offers the common formatting commands.

Other aids:

- Brackets and quotes close automatically; Markdown pairs such as `**` can as well (Preferences → Editor).
- Emoji short codes like `:smile:` with a suggestion list.
- Smart quotes and dashes from `--` and `---` (Preferences → Markdown).
- Spell checking for English (US) and German, with a personal dictionary.
- Pasting HTML from a browser or office program converts it to Markdown; Edit → Paste as Plain Text keeps the text only.
- Edit → Copy As: Markdown, HTML code, HTML without theme styles, or plain text.
- A status bar with word count, character and line count, and reading time.
- Unsaved drafts are kept and can be restored after a crash (Preferences → General); optional automatic saving.
- Files changed outside blattwerk are noticed and can be reloaded.
- Files in other encodings (for example windows-1252) are detected and saved back in their encoding; File → Encoding reopens a file with a different one.

Optional syntax, off by default and turned on under Preferences → Markdown: inline math with `$…$`, subscript `~…~`, superscript `^…^` and highlight `==…==`.

## Blocks

- **Tables**: insert with a size dialog, add, move and delete rows and columns, align columns, Tab moves to the next cell.
- **Code**: fenced code blocks with syntax highlighting for the languages CodeMirror 5 knows, optional line numbers and line wrapping.
- **Math**: display math in `$$` blocks and `` ```math `` fences, rendered with MathJax, including mhchem; optional equation numbering and the physics package.
- **Diagrams**: `` ```mermaid ``, `` ```flow `` (flowchart.js) and `` ```sequence `` (js-sequence-diagrams); a diagram can be saved as SVG or PNG or copied as an image.
- **Task lists**: `- [ ]` and `- [x]` with clickable check boxes.
- **Footnotes**: `[^1]` references and definitions.
- **Alert boxes**: `> [!NOTE]`, `[!TIP]`, `[!IMPORTANT]`, `[!WARNING]` and `[!CAUTION]`.
- Also: YAML front matter, a table of contents from `[toc]`, HTML blocks, horizontal rules and block quotes.

## Modes

- **Source Code Mode** (`Ctrl+/`): the whole document as Markdown text in a code editor.
- **Focus Mode** (`F8`): only the paragraph with the cursor stays at full strength.
- **Typewriter Mode** (`F9`): the line with the cursor stays in the middle of the window.
- **Read Only** (View → Read Only): the document cannot be edited.

## Sidebar and search

The sidebar (`Ctrl+Shift+L`) shows the outline of the document, or the files of the open folder as a list or a tree. Files can be created, renamed, moved to the trash, sorted and filtered there; the outline can be filtered and pinned. File → Quick Open (`Ctrl+P`) finds files in the open folder and in recently used folders.

Find and replace in the document (`Ctrl+F`, `Ctrl+H`) supports case matching, whole words and regular expressions. Search in Files (`Ctrl+Shift+F`) searches all Markdown files of the open folder with the same options, using the bundled [ripgrep](https://github.com/BurntSushi/ripgrep).

## Images

![Images and the sidebar](docs/images/sidebar.png)

Images can be inserted from a file dialog (`Ctrl+Shift+I`), dropped into the document or pasted from the clipboard. Under Preferences → Image you choose what happens to an inserted image: leave it where it is, or copy it next to the document, into `./assets`, into `./<file name>.assets` or into a folder of your choice. Paths are written relative where possible.

The context menu of an image renames or moves the file, copies it, shows it in the file manager or deletes it. Format → Image copies or moves all images of a document at once. Images can be uploaded through PicGo-Core or a custom command of your own.

## Export and import

![The export settings](docs/images/export.png)

Without extra software, File → Export writes:

- **PDF**: paper size, orientation, margins, header and footer with page numbers, bookmarks from the outline.
- **HTML**: with the theme's styles and optionally the outline as a sidebar, or **HTML without styles**.
- **Image**: the whole document as a PNG.

With [Pandoc](https://pandoc.org) (version 2.0 or later) installed, export also offers Word (`.docx`), OpenDocument (`.odt`), RTF, EPUB, LaTeX, PDF through LaTeX, MediaWiki, reStructuredText, Textile and OPML, plus entries with your own Pandoc options or any shell command. File → Import converts `.docx`, `.odt`, LaTeX, reStructuredText, Org, MediaWiki, DokuWiki, Textile, OPML, EPUB and RTF to Markdown; embedded media go into a `<name>.assets` folder.

Export settings (File → Export → Export Settings) keep a list of entries with their options; values can also come from the document's YAML front matter.

## Themes

Two themes come with the app: `blattwerk` (light) and `blattwerk-dark`. The app follows the system's light or dark mode, and you can pick a different theme for each mode in the Themes menu or under Preferences → Appearance.

A theme is a plain CSS file in the theme folder (Themes → Open Theme Folder). Put `my-theme.css` there and choose Themes → Reload Themes. Your own additions go into `base.user.css` (for every theme) or `<theme name>.user.css` (for one theme); they are loaded after the theme and are not listed as themes.

## Window and menus

Preferences → Appearance → Window style chooses the look of the editor windows (takes effect after a restart):

- **Unibody** (default): on Linux and Windows the window has no system frame; a slim title bar shows the file name, a menu button and the window buttons. On macOS the title bar merges with the window, and the menus stay in the system menu bar.
- **Classic**: the system's window frame with a menu bar. On Linux and Windows the menu bar can stay hidden until Alt is pressed (Preferences → Appearance).

The Help menu opens the website and the issue tracker. About blattwerk shows the version and the licenses; on macOS it is in the blattwerk menu.

## Language

The user interface is in English by default and in German when you choose it under Preferences → General → Interface language (takes effect after a restart). The spell checker has its own language setting.

## Keyboard shortcuts

On macOS, `Ctrl` is `Cmd` and `Alt` is `Option`.

| Action | Shortcut |
| --- | --- |
| New file / new window | `Ctrl+N` / `Ctrl+Shift+N` |
| Open / Quick Open | `Ctrl+O` / `Ctrl+P` |
| Save / Save As | `Ctrl+S` / `Ctrl+Shift+S` |
| Reopen closed file | `Ctrl+Shift+T` |
| Preferences | `Ctrl+,` |
| Bold / italic / underline | `Ctrl+B` / `Ctrl+I` / `Ctrl+U` |
| Inline code / strikethrough | ``Ctrl+Shift+` `` / `Alt+Shift+5` |
| Link | `Ctrl+K` |
| Heading 1 to 6 / paragraph | `Ctrl+1` … `Ctrl+6` / `Ctrl+0` |
| Larger / smaller heading | `Ctrl+=` / `Ctrl+-` |
| Quote / bullet list / numbered list | `Ctrl+Shift+Q` / `Ctrl+Shift+]` / `Ctrl+Shift+[` |
| Code block / math block / table | `Ctrl+Shift+K` / `Ctrl+Shift+M` / `Ctrl+T` |
| Move block up / down | `Alt+Up` / `Alt+Down` |
| Insert image | `Ctrl+Shift+I` |
| Paste as plain text / copy as Markdown | `Ctrl+Shift+V` / `Ctrl+Shift+C` |
| Find / replace / next / previous | `Ctrl+F` / `Ctrl+H` / `F3` / `Shift+F3` |
| Sidebar / outline / file list / file tree | `Ctrl+Shift+L` / `Ctrl+Shift+1` / `Ctrl+Shift+2` / `Ctrl+Shift+3` |
| Search in files | `Ctrl+Shift+F` |
| Source code mode / focus mode / typewriter mode | `Ctrl+/` / `F8` / `F9` |
| Zoom in / out / actual size | `Ctrl+Shift+=` / `Ctrl+Shift+-` / `Ctrl+Shift+0` |
| Full screen | `F11` |

Own shortcuts go into the advanced settings (File → Preferences → Open Advanced Settings, the file `conf.user.json`). The key is the English menu item, optionally with its menu, the value the shortcut; an empty value removes a shortcut:

```jsonc
"keyBinding": {
  "View>Focus Mode": "Ctrl+Alt+F",
  "Search in Files": "Ctrl+Alt+S",
}
```

## Command line

```sh
blattwerk notes.md      # open a file (a file that does not exist yet is created on the first save)
blattwerk ~/notes       # open a folder in the sidebar
blattwerk .             # open the current folder
blattwerk --new         # open an empty window
blattwerk --reopen-file # reopen the file closed last
```

`blattwerk` stands for the program: the AppImage or the `blattwerk` executable on Linux, `blattwerk.exe` on Windows, `blattwerk.app/Contents/MacOS/blattwerk` on macOS. Several files and folders can be given at once. When blattwerk is already running, the files open in the running instance. Without arguments, the setting File → Open on Startup decides what opens.

## Files

Settings and themes live in one folder, the usual place for application data on each system:

| System | Settings folder | Cache |
| --- | --- | --- |
| Linux | `~/.config/blattwerk` (`$XDG_CONFIG_HOME/blattwerk` when that variable is set) | `~/.cache/blattwerk` (`$XDG_CACHE_HOME/blattwerk`) |
| macOS | `~/Library/Application Support/blattwerk` | `~/Library/Caches/blattwerk` |
| Windows | `%APPDATA%\blattwerk` | `%LOCALAPPDATA%\blattwerk\Cache` |

The cache only holds temporary files while exporting. Themes → Open Theme Folder opens the `themes` folder inside the settings folder.

Inside it:

- `settings.json`: preferences, chosen themes, export settings
- `conf.user.json`: advanced settings (shortcuts, menu bar, fonts, web search services, Chromium switches)
- `themes/`: themes and user CSS
- `drafts/`: unsaved drafts
- `dictionary.txt`: words added to the spell checker
- `images/`: pasted images when no image folder rule applies

## Build from source

You need Node.js 26 and npm.

```sh
npm ci            # install dependencies
npm run dev       # start the app in development mode
npm test          # unit and round-trip tests (Vitest)
npm run e2e       # end-to-end tests (Playwright); needs Linux with Sway, runs headless
npm run package   # build packages for the running system into release/
```

The end-to-end tests start the app in a headless Sway session (`scripts/headless.sh`), so no window appears on the screen.

## License

MIT, see [LICENSE](LICENSE). The licenses of the bundled libraries are listed in [THIRD_PARTY_LICENSES](THIRD_PARTY_LICENSES).
