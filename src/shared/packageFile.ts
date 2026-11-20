/**
 * Board package files. New packages are saved as .roadworks; .planboard files (the older name of the same format)
 * still open, import and double-click.
 */
export const PACKAGE_EXT = '.roadworks'

/** Every extension a package file may have, for open and import dialogs (without the dot). */
export const PACKAGE_EXTENSIONS = ['roadworks', 'planboard']

/** The open and import dialogs' filter. */
export const PACKAGE_FILTER = { name: 'RoadWorks package', extensions: PACKAGE_EXTENSIONS }

/** A .roadworks or .planboard file name or path. */
export function isPackageFile(path: string): boolean {
  return /\.(roadworks|planboard)$/i.test(path)
}
