// English texts: the source of all keys. A new area needs a file here, one in ../de and an entry
// in both index files.
import menu from './menu'
import dialogs from './dialogs'
import errors from './errors'
import files from './files'
import exportTexts from './export'
import renderer from './renderer'
import prefs from './prefs'

export default { menu, dialogs, errors, files, export: exportTexts, renderer, prefs }
