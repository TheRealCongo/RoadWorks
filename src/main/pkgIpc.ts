import { app, ipcMain } from 'electron'
import { promises as fsp } from 'fs'
import { createHash } from 'crypto'
import { join } from 'path'
import type { Board } from '../shared/model'
import type { TemplateInfo } from '../shared/api'
import { newId } from '../shared/ids'
import { contentBounds, linkedBoards } from '../shared/agent/ops'
import { exportPackage, importPackage, readManifest, readPreviewSource, collectBoardTree } from './workspace/packages'
import { writeAtomic } from './workspace/fsAtomic'
import { renderRegion } from './agent/render'
import { PACKAGE_EXT, isPackageFile } from '../shared/packageFile'
import { isAllowedPath, state } from './state'

function store() {
  if (!state.store) throw new Error('No workspace is open')
  return state.store
}

function builtinDir(): string {
  return app.isPackaged ? join(process.resourcesPath, 'templates') : join(__dirname, '../../resources/templates')
}

async function listDir(dir: string, builtin: boolean): Promise<TemplateInfo[]> {
  let names: string[] = []
  try {
    names = await fsp.readdir(dir)
  } catch {
    return []
  }
  const out: TemplateInfo[] = []
  for (const n of names.filter((x) => isPackageFile(x)).sort()) {
    const path = join(dir, n)
    try {
      const m = await readManifest(path)
      out.push({ id: (builtin ? 'builtin:' : 'user:') + n, title: m.title, description: m.description ?? '', category: m.category ?? '', builtin, path })
    } catch {
      // skip unreadable packages
    }
  }
  return out
}

function safeFile(s: string): string {
  return s.replace(/[<>:"/\\|?*\u0000-\u001f]+/g, '').replace(/[. ]+$/, '').trim().slice(0, 60) || 'template'
}

const dataUrl = (png: Uint8Array): string => 'data:image/png;base64,' + Buffer.from(png).toString('base64')

/**
 * A board's picture for galleries (480 px on the long side), or null for an empty board. With the workspace's `boards`,
 * its board links show the boards they open, as in the agents' render. A template keeps no board archived, so its
 * picture doesn't call any archived either.
 */
async function renderThumb(board: Board, boards: Board[] = []): Promise<Uint8Array | null> {
  const b = contentBounds(board)
  if (!b) return null
  const linked = linkedBoards(board, Object.fromEntries(boards.map((x) => [x.id, x])))
  return new Uint8Array(await renderRegion(board, b, 480, { linked, archived: [] }))
}

/** Thumbnails are cached by file and modification time, so a gallery opens instantly the second time. */
async function cachedThumb(path: string): Promise<string | null> {
  const st = await fsp.stat(path)
  const key = createHash('sha1').update(`${path}|${st.mtimeMs}|${st.size}`).digest('hex')
  const file = join(app.getPath('userData'), 'template-thumbs', `${key}.png`)
  try {
    return dataUrl(new Uint8Array(await fsp.readFile(file)))
  } catch {
    // not cached yet
  }
  const src = await readPreviewSource(path)
  const png = src.thumb ?? (src.root ? await renderThumb(src.root) : null)
  if (!png) return null
  await fsp.mkdir(join(app.getPath('userData'), 'template-thumbs'), { recursive: true })
  await writeAtomic(file, png)
  return dataUrl(png)
}

/** Where a package may be read from: a dialog pick, the built-ins, this workspace's templates, an opened file. */
function readable(path: string): boolean {
  const userTemplates = join(store().root, 'templates')
  return isAllowedPath(path) || path.startsWith(builtinDir()) || path.startsWith(userTemplates) || state.openedFiles.has(path)
}

export function registerPackageIpc(): void {
  ipcMain.handle('pb:pkg.exportBoard', async (_e, boardId: string, path: string, boards: Board[], title: string) => {
    if (!isAllowedPath(path)) throw new Error('That file was not chosen in a dialog')
    await exportPackage(store(), boardId, boards, { title }, path)
  })
  ipcMain.handle('pb:pkg.import', async (_e, path: string) => {
    if (!readable(path)) throw new Error('That file was not chosen in a dialog')
    const r = await importPackage(store(), path, newId)
    return { rootBoardId: r.rootBoardId, boards: r.boards }
  })
  ipcMain.handle('pb:pkg.listTemplates', async () => {
    const user = state.store ? await listDir(join(state.store.root, 'templates'), false) : []
    return [...(await listDir(builtinDir(), true)), ...user]
  })
  ipcMain.handle('pb:pkg.templateThumb', async (_e, path: string) => {
    if (!readable(path)) throw new Error('That template is not in this workspace')
    return cachedThumb(path)
  })
  ipcMain.handle('pb:pkg.boardThumb', async (_e, boardId: string, boards: Board[]) => {
    const b = boards.find((x) => x.id === boardId)
    const png = b ? await renderThumb(b, boards) : null
    return png ? dataUrl(png) : null
  })
  ipcMain.handle('pb:pkg.saveTemplate', async (_e, boardId: string, boards: Board[], title: string, description: string, category?: string) => {
    const s = store()
    const tree = collectBoardTree(boardId, boards)
    if (tree.length === 0) throw new Error('Board not found')
    const dir = join(s.root, 'templates')
    await fsp.mkdir(dir, { recursive: true })
    let file = join(dir, safeFile(title) + PACKAGE_EXT)
    for (let i = 2; await fsp.stat(file).then(() => true, () => false); i++) file = join(dir, `${safeFile(title)} ${i}${PACKAGE_EXT}`)
    const thumb = (await renderThumb(tree[0], boards).catch(() => null)) ?? undefined
    await exportPackage(s, boardId, boards, { title, description, category: category?.trim().slice(0, 40) || undefined, thumb }, file)
  })
}
