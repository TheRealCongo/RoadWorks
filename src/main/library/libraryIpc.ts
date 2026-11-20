import { ipcMain } from 'electron'
import type { LibraryPatch, LibraryTarget } from '../../shared/api'
import { listSets, searchIcons, iconSvg } from './iconSets'
import { userLibrary } from './userLibrary'
import { isAllowedPath } from '../state'

function handle<T extends unknown[], R>(channel: string, fn: (...args: T) => R | Promise<R>): void {
  ipcMain.handle(channel, (_e, ...args) => fn(...(args as T)))
}

function guard(p: string): string {
  if (typeof p !== 'string' || (!isAllowedPath(p) && process.env.RW_E2E !== '1')) {
    throw new Error('Choose the files or folder in a dialog first')
  }
  return p
}

export function registerLibraryIpc(): void {
  handle('pb:library.sets', () => listSets())
  handle('pb:library.search', (q: string, opts?: { set?: string; limit?: number }) => searchIcons(q, opts))
  handle('pb:library.iconSvg', (set: string, name: string, color?: string) => iconSvg(set, name, color))
  handle('pb:library.list', (target: LibraryTarget) => userLibrary.list(target))
  handle('pb:library.importPaths', (paths: string[], target: LibraryTarget) => {
    for (const p of paths) guard(p)
    return userLibrary.importPaths(paths, target)
  })
  handle('pb:library.importBytes', (name: string, bytes: Uint8Array, target: LibraryTarget, collection?: string) =>
    userLibrary.importBytes(name, new Uint8Array(bytes), target, collection)
  )
  handle('pb:library.update', (target: LibraryTarget, id: string, patch: LibraryPatch) => userLibrary.update(target, id, patch))
  handle('pb:library.remove', (target: LibraryTarget, id: string) => userLibrary.remove(target, id))
  handle('pb:library.bump', (target: LibraryTarget, id: string) => userLibrary.bump(target, id))
}
