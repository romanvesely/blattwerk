import type en from '../en/files'
import type { Strings } from '../types'

const files: Strings<typeof en> = {
  'untitled': 'Unbenannt',
  'newFolder': 'Neuer Ordner',
  'copyName': '{name} Kopie{ext}',
  'imagePrefix': 'bild',

  'undo.newFile': 'Neue Datei',
  'undo.newFolder': 'Neuer Ordner',
  'undo.rename': 'Umbenennen',
  'undo.move': 'Verschieben',
  'undo.trash': 'Löschen',

  'dictionary.de-DE': 'Deutsch',
  'dictionary.en-US': 'Englisch (US)',

  'confText': `// Erweiterte Einstellungen für blattwerk.
// Kommentare mit // oder /* */ und ein Komma nach dem letzten Eintrag sind erlaubt.
// Änderungen wirken beim nächsten Fenster; Tastenkürzel und Menüleiste sofort nach dem Speichern.
{
  // Standardschriften, wo weder Theme noch Grundstil eine Schrift setzen. Leer = Vorgabe des Systems.
  "defaultFontFamily": {
    "standard": "",
    "serif": "",
    "sansSerif": "",
    "monospace": "",
  },

  // Menüleiste verstecken, bis Alt gedrückt wird.
  "autoHideMenuBar": false,

  // Suchdienste für „Auswahl im Netz suchen“: [Name, Adresse mit %s für den Suchtext].
  "searchService": [
    ["DuckDuckGo", "https://duckduckgo.com/?q=%s"],
    ["Wikipedia", "https://{wikipedia}.wikipedia.org/w/index.php?search=%s"],
  ],

  // Eigene Tastenkürzel: Menüeintrag auf Englisch (wie im englischen Menü, ohne „…“) oder
  // „Menu>Item“ → Kürzel. Schreibweise wie "Ctrl+Shift+K", "Alt+F2", "F7". Ein leeres Kürzel
  // entfernt das bisherige.
  // Beispiel: "View>Focus Mode": "Ctrl+Alt+F",
  "keyBinding": {
  },

  // Zusätzliche Chromium-Schalter, z. B. ["disable-gpu"] oder ["force-device-scale-factor", "1.25"].
  // Wirken erst nach einem Neustart.
  "flags": [
  ],

  // Minuten zwischen zwei automatischen Speichervorgängen (nur mit „Automatisch speichern“).
  "autoSaveTimer": 3,
}
`,
}
export default files
