// German texts; each area file is checked against the English one (src/i18n/types.ts).
import type en from '../en'
import menu from './menu'
import dialogs from './dialogs'
import errors from './errors'
import files from './files'
import exportTexts from './export'
import renderer from './renderer'
import prefs from './prefs'

const de: { [A in keyof typeof en]: { readonly [K in keyof (typeof en)[A]]: string } } = {
  menu, dialogs, errors, files, export: exportTexts, renderer, prefs,
}
export default de
