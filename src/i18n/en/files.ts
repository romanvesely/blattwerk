// Default names, labels of file actions, dictionaries and the text of new config files.
export default {
  'untitled': 'Untitled',
  'newFolder': 'New Folder',
  /** "notes.md" -> "notes copy.md" */
  'copyName': '{name} copy{ext}',
  /** prefix of pasted image files: "image-20261204-093000.png" */
  'imagePrefix': 'image',

  'undo.newFile': 'New File',
  'undo.newFolder': 'New Folder',
  'undo.rename': 'Rename',
  'undo.move': 'Move',
  'undo.trash': 'Delete',

  'dictionary.de-DE': 'German',
  'dictionary.en-US': 'English (US)',

  /** conf.user.json as written on first use or reset ({wikipedia}: language subdomain) */
  'confText': `// Advanced settings for blattwerk.
// Comments with // or /* */ and a comma after the last entry are allowed.
// Changes apply to the next window; key bindings and the menu bar right after saving.
{
  // Default fonts where neither the theme nor the base style sets a font. Empty = system default.
  "defaultFontFamily": {
    "standard": "",
    "serif": "",
    "sansSerif": "",
    "monospace": "",
  },

  // Hide the menu bar until Alt is pressed.
  "autoHideMenuBar": false,

  // Search services for "Search Selection on the Web": [name, address with %s for the search text].
  "searchService": [
    ["DuckDuckGo", "https://duckduckgo.com/?q=%s"],
    ["Wikipedia", "https://{wikipedia}.wikipedia.org/w/index.php?search=%s"],
  ],

  // Own shortcuts: the English menu item (as in the menu, without "…") or "Menu>Item" -> shortcut.
  // Written like "Ctrl+Shift+K", "Alt+F2", "F7". An empty shortcut removes the current one.
  // Example: "View>Focus Mode": "Ctrl+Alt+F",
  "keyBinding": {
  },

  // Extra Chromium switches, e.g. ["disable-gpu"] or ["force-device-scale-factor", "1.25"].
  // They take effect after a restart.
  "flags": [
  ],

  // Minutes between two automatic saves (only with "Save automatically").
  "autoSaveTimer": 3,
}
`,
}
