import { promises as fsp } from 'fs'
import { join, resolve, sep } from 'path'

/** Board ids are opaque file-name-safe strings (see src/shared/ids.ts). */
const BOARD_ID = /^[0-9A-Za-z_-]{1,64}$/

export function validBoardId(id: string): boolean {
  return BOARD_ID.test(id)
}

/**
 * True when `p` is `root` itself or lives underneath it.
 * Both paths are resolved first, so `..` escapes are rejected.
 * Windows paths compare case-insensitively.
 */
export function insideRoot(root: string, p: string): boolean {
  const r = resolve(root)
  const t = resolve(p)
  const fold = (s: string): string => (process.platform === 'win32' ? s.toLowerCase() : s)
  const rf = fold(r)
  const tf = fold(t)
  if (tf === rf) return true
  const prefix = rf.endsWith(sep) ? rf : rf + sep
  return tf.startsWith(prefix)
}

/** Names Windows keeps for devices, also with an extension (CON, nul.txt, COM1…). */
const DEVICE = /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(\..*)?$/i

/**
 * A workspace name as one Windows folder name: characters Windows refuses become spaces, trailing dots and spaces
 * go (Windows drops them), a device name gets a "_", and it stays short enough for the boards inside.
 */
export function safeFolderName(name: string): string {
  let s = name.replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80).replace(/[. ]+$/, '')
  if (DEVICE.test(s)) s = s.replace(/^[^.]+/, (m) => `${m}_`)
  return s || 'Workspace'
}

/**
 * The folder for a new workspace in `parent` (BaseWorks' DataFolder): `<parent>\<safe name>`, or "<safe name> 2",
 * " 3"… while that one exists and isn't empty. Always directly inside `parent`; not created here.
 */
export async function newWorkspaceFolder(parent: string, name: string): Promise<string> {
  const base = safeFolderName(name)
  for (let n = 1; n < 1000; n++) {
    const dir = join(parent, n === 1 ? base : `${base} ${n}`)
    try {
      if ((await fsp.readdir(dir)).length === 0) return dir
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code
      if (code === 'ENOENT') return dir
      // a file of that name: try the next number
      if (code !== 'ENOTDIR') throw e
    }
  }
  throw new Error(`There are too many workspaces named "${base}" in ${parent}.`)
}
