// Editor window. Keys are grouped by module: footer.* = src/renderer/statusbar/footer.ts,
// sidebar.* = src/renderer/sidebar/, table.* = src/editor/nodes/table.ts and so on.
export default {
  'footer.sidebar': 'Sidebar',
  'footer.sourceMode': 'Source Code Mode (Ctrl+/)',
  'footer.exitSourceMode': 'Exit Source Code Mode',
  'footer.focusMode': 'Focus Mode (F8)',
  'footer.typewriterMode': 'Typewriter Mode (F9)',
  'footer.count': 'Word Count',
  'footer.selection': 'Selection',
  'footer.document': 'Document',
  'footer.readingTime': 'Reading Time',
  'footer.lines': 'Lines',
  'footer.words': 'Words',
  'footer.chars': 'Characters',
  'footer.wordCount.one': '{n} word',
  'footer.wordCount.other': '{n} words',
  /** {sel}: words in the selection */
  'footer.ofWords.one': '{sel} of {n} word',
  'footer.ofWords.other': '{sel} of {n} words',
  'footer.minutes.one': '{n} minute',
  'footer.minutes.other': '{n} minutes',
  'footer.underOneMinute': 'less than 1 minute',

  // sidebar: tabs, footer buttons, messages, sort and filter menu
  'sidebar.files': 'Files',
  'sidebar.outline': 'Outline',
  'sidebar.pinOutline': 'Pin Outline',
  'sidebar.unpinOutline': 'Unpin Outline',
  'sidebar.globPlaceholder': 'Pattern, e.g. *.png, !draft-*',
  'sidebar.sortAndFilter': 'Sort and Filter',
  'sidebar.newFile': 'New File',
  'sidebar.listOrTree': 'List or Tree',
  'sidebar.flatOrCollapsible': 'Flat or Collapsible',
  'sidebar.collapseAll': 'Collapse or Expand All',
  'sidebar.cannotOpenFolder': 'Cannot open the folder',
  /** {name}: file name */
  'sidebar.cannotOpenFile': 'Cannot open “{name}”',
  'sidebar.actionFailed': 'Action failed',
  'sidebar.cannotUndo': 'Cannot undo',
  'sidebar.sort.natural': 'Natural',
  'sidebar.sort.alpha': 'Alphabetical',
  'sidebar.sort.modified': 'Date Modified',
  'sidebar.sort.created': 'Date Created',
  'sidebar.sort.ascending': 'Ascending',
  'sidebar.sort.descending': 'Descending',
  'sidebar.sort.foldersFirst': 'Folders First',
  'sidebar.filter.hidden': 'Show Hidden Files',
  'sidebar.filter.allFiles': 'Show All Files',
  /** {glob}: the pattern */
  'sidebar.filter.glob': 'Custom Pattern: {glob}',
  'sidebar.filter.globNew': 'Custom Pattern…',
  'sidebar.recent': 'Recently Used',
  'sidebar.openFolder': 'Open Folder…',

  // file list and tree (files-view.ts)
  'files.tooMany': 'Too many files, not all of them are shown.',
  'files.none': 'No files in this folder.',
  'files.open': 'Open',
  'files.openWindow': 'Open in New Window',
  'files.newFile': 'New File',
  'files.newFolder': 'New Folder',
  'files.rename': 'Rename',
  'files.trash': 'Move to Trash',
  'files.copyPath': 'Copy Path',
  'files.reveal': 'Show in File Manager',
  /** {action}: what the undo would revert, e.g. "Rename" */
  'files.undoAction': 'Undo {action}',
  'files.undo': 'Undo',
  'files.refresh': 'Refresh',
  'files.openFolder': 'Open Folder…',

  // outline tab
  'outline.filter': 'Filter outline',
  'outline.none': 'No headings',
  'outline.empty': '(empty)',

  // Open Quickly
  'quickOpen.placeholder': 'Search files…',
  'quickOpen.loading': 'Loading…',
  'quickOpen.recent': 'Recently Used',
  /** {folder}: name of the open folder */
  'quickOpen.inFolder': 'In {folder} and recently used folders',
  'quickOpen.inRecentFolders': 'In recently used folders',
  'quickOpen.folders': 'Folders',
  'quickOpen.noMatches': 'No results',
  'quickOpen.noFiles': 'No files yet',

  // recently used files and folders
  'recent.pin': 'Pin',
  'recent.unpin': 'Unpin',
  'recent.remove': 'Remove from List',
  'recent.none': 'No entries',
  'recent.openFolder': 'Open Folder…',
  'recent.clear': 'Clear List',
  'recent.folders': 'Recent Folders',
  'recent.files': 'Recent Files',

  // search across files (sidebar)
  'fileSearch.placeholder': 'Search in files',
  'fileSearch.close': 'Close Search',
  'fileSearch.matchCase': 'Match Case',
  'fileSearch.wholeWord': 'Whole Word',
  'fileSearch.regex': 'Regular Expression',
  'fileSearch.noMatches': 'No results',
  /** "12 matches in 3 files": the two halves */
  'fileSearch.matches.one': '{n} match',
  'fileSearch.matches.other': '{n} matches',
  'fileSearch.inFiles.one': 'in {n} file',
  'fileSearch.inFiles.other': 'in {n} files',
  'fileSearch.truncated': '(too many, list shortened)',
  'fileSearch.line': 'Line {n}',

  // find and replace bar
  'search.find': 'Find',
  'search.replace': 'Replace',
  'search.close': 'Close (Esc)',
  'search.matchCase': 'Match Case',
  'search.wholeWord': 'Whole Word',
  'search.regex': 'Regular Expression',
  'search.previous': 'Previous Match (Shift+F3)',
  'search.next': 'Next Match (F3)',
  'search.replaceOne': 'Replace',
  'search.replaceOneTitle': 'Replace Current Match',
  'search.replaceAll': 'All',
  'search.replaceAllTitle': 'Replace All Matches',
  'search.invalid': 'Invalid expression',
  'search.noMatches': 'No results',
  /** {i}: current match, {n}: all matches */
  'search.position': '{i} of {n}',

  // floating toolbar
  'toolbar.label': 'Format',
  'toolbar.bold': 'Bold (Ctrl+B)',
  'toolbar.italic': 'Italic (Ctrl+I)',
  'toolbar.strike': 'Strikethrough (Alt+Shift+5)',
  'toolbar.code': 'Code (Ctrl+Shift+`)',
  'toolbar.link': 'Link (Ctrl+K)',
  'toolbar.heading': 'Heading {n} (Ctrl+{n})',
  'toolbar.paragraph': 'Paragraph (Ctrl+0)',
  'toolbar.quote': 'Quote (Ctrl+Shift+Q)',
  'toolbar.bulletList': 'Bullet List (Ctrl+Shift+])',
  'toolbar.orderedList': 'Numbered List (Ctrl+Shift+[)',

  // notice bar and zoom hint (modes/index.ts)
  'modes.focusTitle': 'Focus Mode is on.',
  'modes.focusText': 'Only the paragraph with the cursor stays at full strength. Press F8 or choose View → Focus Mode to turn it off.',
  'modes.typewriterTitle': 'Typewriter Mode is on.',
  'modes.typewriterText': 'The line with the cursor stays in the middle of the window. Press F9 or choose View → Typewriter Mode to turn it off.',
  'modes.dontShowAgain': 'Don’t show again',
  'modes.close': 'Close',
  /** {n}: zoom in percent */
  'modes.zoom': '{n}%',

  // link context menu
  'links.open': 'Open Link',
  'links.copy': 'Copy Link Address',

  // drafts dialog
  'drafts.title': 'Restore Drafts',
  'drafts.hint': 'Unsaved changes from windows that crashed or were closed without saving.',
  'drafts.openFolder': 'Open Folder',
  'drafts.close': 'Close',
  'drafts.none': 'No drafts.',
  'drafts.empty': '(empty)',
  'drafts.open': 'Open',
  'drafts.delete': 'Delete',
  'drafts.bytes.one': '{n} byte',
  'drafts.bytes.other': '{n} bytes',
  'drafts.kilobytes': '{n} KB',

  // save notice and rename prompt (k/index.ts)
  'doc.copyOpened': 'Copy opened',
  'doc.saved': 'Saved',
  'doc.rename': 'Rename',
  'doc.newName': 'New name',
  'doc.cancel': 'Cancel',
  'doc.renameFailed': 'Could not rename',

  // images: dialogs, context menu, messages
  'images.cancel': 'Cancel',
  'images.saveFirstTitle': 'Save the Document First',
  /** {folder}: target folder of copied images */
  'images.saveFirstText': 'The image is to be copied to “{folder}”, relative to the document. For that the document needs a location.',
  'images.insertWithoutCopy': 'Insert Without Copying',
  'images.save': 'Save…',
  'images.createFolderTitle': 'Create Image Folder',
  'images.createFolderText': 'The folder “{dir}” for inserted images does not exist. Create it now?',
  'images.createFolderContinue': 'Create Folder and Continue',
  'images.renameOrMove': 'Rename or Move…',
  'images.renameTitle': 'Rename or Move Image',
  'images.renameText': 'New path, relative to the document or absolute:',
  'images.apply': 'Apply',
  /** {name}: the image folder from the preferences or the YAML header */
  'images.moveToRule': 'Move to “{name}”',
  'images.copyToRule': 'Copy to “{name}”',
  'images.copyTo': 'Copy to…',
  'images.upload': 'Upload',
  'images.uploading': 'Uploading…',
  'images.uploadFailed': 'Upload failed',
  'images.uploaded': 'Uploaded.',
  'images.writeHtml': 'Write as HTML (<img>)',
  'images.writeMarkdown': 'Write as Markdown',
  'images.originalSize': 'Original Size',
  'images.zoom': 'Zoom {n}%',
  'images.showInFolder': 'Show in Folder',
  'images.openInBrowser': 'Open in Browser',
  'images.copyContent': 'Copy Image',
  'images.copied': 'Image copied.',
  'images.copyPath': 'Copy Image Path',
  'images.remove': 'Remove Image',
  'images.trash': 'Delete Image and File',
  'images.trashTitle': 'Delete Image',
  /** {file}: path of the image file */
  'images.trashText': 'Move “{file}” to the trash and remove the image from the document?',
  'images.delete': 'Delete',
  'images.reloadAll': 'Reload All Images',
  'images.none': 'No images in the document.',
  'images.movedAll': 'Images moved to {dir}.',
  'images.copiedAll': 'Images copied to {dir}.',
  'images.noUploader': 'Set up an uploader first (Preferences › Image).',
  'images.uploadAllTitle': 'Upload All Local Images',
  'images.uploadAllText': 'The uploader gets the paths of all local images in this document; the service behind it sees the images. Continue?',
  'images.uploadedCount.one': '{n} image uploaded.',
  'images.uploadedCount.other': '{n} images uploaded.',

  // spell checking: context menu and status bar
  'spell.noSuggestions': 'No suggestions',
  /** {word}: the word under the cursor */
  'spell.learn': 'Add “{word}” to Dictionary',
  'spell.unlearn': 'Remove “{word}” from Dictionary',
  'spell.title': 'Spelling',
  'spell.turnOff': 'Turn Spell Check Off',
  'spell.turnOn': 'Turn Spell Check On',

  // code blocks
  'code.language': 'Language',
  'code.copy': 'Copy Content',

  // diagrams
  'diagram.saveSvg': 'Save as SVG',
  'diagram.savePng': 'Save as PNG',
  'diagram.copyImage': 'Copy as Image',
  'diagram.noOutput': 'No diagram was produced',
  /** {lang}: language of the code fence */
  'diagram.unknownLang': 'Unknown diagram language: {lang}',

  // footnotes
  /** {label}: footnote label */
  'footnote.missing': 'Footnote missing. Definition: [^{label}]: …',
  'footnote.back': 'Back to Reference',

  // HTML and math blocks
  'html.done': 'Done',
  'math.source': 'Source',
  'math.done': 'Done',
  'math.placeholder': 'Equation',
  'math.unavailable': 'MathJax is not available here',
  'math.loadFailed': 'MathJax could not be loaded',

  // tables: toolbar, resize popover, context menu, insert dialog
  'table.resize': 'Resize',
  'table.alignLeft': 'Align Left',
  'table.alignCenter': 'Align Center',
  'table.alignRight': 'Align Right',
  'table.more': 'More Actions',
  'table.delete': 'Delete Table',
  'table.apply': 'Apply',
  'table.rows': 'Rows',
  'table.columns': 'Columns',
  'table.insertRowAbove': 'Insert Row Above',
  'table.insertRowBelow': 'Insert Row Below',
  'table.insertColumnLeft': 'Insert Column Left',
  'table.insertColumnRight': 'Insert Column Right',
  'table.moveRowUp': 'Move Row Up',
  'table.moveRowDown': 'Move Row Down',
  'table.moveColumnLeft': 'Move Column Left',
  'table.moveColumnRight': 'Move Column Right',
  'table.deleteRow': 'Delete Row',
  'table.deleteColumn': 'Delete Column',
  'table.insertTitle': 'Insert Table',
  'table.insert': 'Insert',
  'table.cancel': 'Cancel',

  // table of contents
  'toc.delete': 'Delete Table of Contents',
  'toc.placeholder': 'Table of Contents',

  // title bar of the unibody window style (src/renderer/titlebar)
  'titlebar.menu': 'Menu',
  'titlebar.minimize': 'Minimize',
  'titlebar.maximize': 'Maximize',
  'titlebar.restore': 'Restore',
  'titlebar.close': 'Close',
}
