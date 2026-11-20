import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron'
import { promises as fsp } from 'fs'
import { join } from 'path'
import type { Board } from '../../shared/model'
import { RoadmapError, type Kind, type Op } from '../../shared/roadmap/model'
import { runRoadmapTool } from '../../shared/roadmap/tools'
import { projectActivity } from '../github/ipc'
import { loadSettings, saveSettings } from '../settings'
import { state } from '../state'
import { exportPackage } from '../workspace/packages'
import { writeAtomic } from '../workspace/fsAtomic'
import { suiteDataFolder } from '../launcher'
import { RoadmapStore, type RoadmapState } from './roadmapStore'
import { EXPORT_EXT, exportProject, exportRoadmap, parseExport, roadmapMarkdown, serializeExport } from '../../shared/roadmap/exchange'
import { PACKAGE_EXT } from '../../shared/packageFile'

/** Plan boards go into this subfolder of a project's folder, one .roadworks file each. */
const PLAN_DIR = 'RoadWorks'
const INDEX = '.roadworks-index.json'

const fold = (p: string): string => (process.platform === 'win32' ? p.toLowerCase() : p)

function win(): BrowserWindow | undefined {
  return state.win ?? BrowserWindow.getFocusedWindow() ?? undefined
}

function roadmap(): RoadmapStore {
  if (!state.roadmap) throw new Error('Open a workspace first.')
  return state.roadmap
}

/** Opens the roadmap of the workspace that was just opened. */
export async function openRoadmap(root: string): Promise<void> {
  state.roadmap?.close()
  const store = new RoadmapStore(root)
  state.roadmap = store
  await store.open()
  state.win?.webContents.send('pb:roadmap.changed', store.current)
  store.onChange((s) => state.win?.webContents.send('pb:roadmap.changed', s))
}

/** The roadmap tools for the agent host. */
export async function callRoadmapTool(name: string, args: Record<string, unknown>): Promise<string> {
  const store = roadmap()
  return runRoadmapTool(name, args, {
    read: () => {
      if (store.current.error) throw new RoadmapError(`${store.current.error} Ask the user to fix roadmap.json.`)
      return store.current.doc
    },
    apply: (op, kind, id, data) => store.apply(op, kind, id, data),
    history: (target, since) => projectActivity(target.project, since)
  })
}

async function trusted(folder: string): Promise<boolean> {
  const s = await loadSettings()
  return (s.roadmapFolders ?? []).some((f) => fold(f) === fold(folder))
}

function fileName(title: string): string {
  const base = title.replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '') || 'Plan board'
  return `${base.slice(0, 80)}${PACKAGE_EXT}`
}

/**
 * Writes a copy of each plan board of a project (the boards under its project board, and the project
 * board itself when it has content) into <project folder>/RoadWorks/. Only into folders the user chose.
 */
export async function savePlanBoards(projectId: string, boards: Board[]): Promise<{ written: number; folder: string | null }> {
  const doc = roadmap().current.doc
  const p = doc.projects[projectId]
  if (!p || !p.folder || !p.boardId) return { written: 0, folder: null }
  if (!(await trusted(p.folder))) throw new Error('That folder was not chosen in RoadWorks. Choose it again in Edit project.')
  if (!state.store) throw new Error('Open a workspace first.')
  const byId = new Map(boards.map((b) => [b.id, b]))
  const projectBoard = byId.get(p.boardId)
  if (!projectBoard) return { written: 0, folder: p.folder }
  const dir = join(p.folder, PLAN_DIR)
  await fsp.mkdir(dir, { recursive: true })
  let index: Record<string, string> = {}
  try {
    index = JSON.parse(await fsp.readFile(join(dir, INDEX), 'utf8'))
  } catch {
    index = {}
  }
  const plan = boards.filter((b) => b.parentBoardId === p.boardId)
  const targets: { board: Board; tree: Board[] }[] = plan.map((b) => ({ board: b, tree: boards }))
  if (projectBoard.nodes.length || projectBoard.strokes.length) targets.push({ board: projectBoard, tree: [projectBoard] })
  const taken = new Set<string>()
  let written = 0
  for (const { board, tree } of targets) {
    let name = board.id === p.boardId ? fileName(`${board.title} (project board)`) : fileName(board.title)
    for (let n = 2; taken.has(fold(name)); n++) name = name.replace(/( \(\d+\))?\.roadworks$/, ` (${n})${PACKAGE_EXT}`)
    taken.add(fold(name))
    const old = index[board.id]
    if (old && fold(old) !== fold(name)) {
      try {
        await fsp.rename(join(dir, old), join(dir, name))
      } catch {
        // the old copy is gone or locked; a fresh one is written below
      }
    }
    await exportPackage(state.store, board.id, tree, { title: board.title, description: `Plan board of ${p.name}` }, join(dir, name))
    index[board.id] = name
    written++
  }
  await writeAtomic(join(dir, INDEX), JSON.stringify(index, null, 1))
  return { written, folder: p.folder }
}

/** A file name from a title: no characters Windows refuses, never empty. */
function safeName(title: string, fallback: string): string {
  return title.replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '').slice(0, 80) || fallback
}

/** The save dialog for an export; answers the chosen path (always ending in `ext`) or null. */
async function askSavePath(title: string, defaultName: string, ext: string, filter: Electron.FileFilter): Promise<string | null> {
  const w = win()
  const opts: Electron.SaveDialogOptions = { title, defaultPath: defaultName + ext, filters: [filter] }
  const r = w ? await dialog.showSaveDialog(w, opts) : await dialog.showSaveDialog(opts)
  if (r.canceled || !r.filePath) return null
  const p = r.filePath
  return p.toLowerCase().endsWith(ext) ? p : p.replace(/\.json$/i, '').replace(/\.md$/i, '') + ext
}

const ROADMAP_FILTER: Electron.FileFilter = { name: 'RoadWorks roadmap', extensions: ['json'] }

/** Saves the whole roadmap (projectId null) or one project as a .roadmap.json file. Answers the path, or null when cancelled. */
export async function exportRoadmapFile(projectId: string | null): Promise<string | null> {
  const doc = roadmap().current.doc
  const stamp = { version: app.getVersion(), now: new Date().toISOString() }
  const e = projectId ? exportProject(doc, projectId, stamp) : exportRoadmap(doc, stamp)
  const name = projectId ? safeName(doc.projects[projectId].name, 'Project') : safeName(doc.title, 'Roadmap')
  const path = await askSavePath(projectId ? 'Export project' : 'Export roadmap', name, EXPORT_EXT, ROADMAP_FILTER)
  if (!path) return null
  await writeAtomic(path, serializeExport(e))
  return path
}

function handle<T extends unknown[], R>(channel: string, fn: (...args: T) => R | Promise<R>): void {
  ipcMain.handle(channel, (_e, ...args) => fn(...(args as T)))
}

export function registerRoadmapIpc(): void {
  handle('pb:roadmap.get', (): RoadmapState | null => state.roadmap?.current ?? null)
  handle('pb:roadmap.apply', (op: Op, kind: Kind, id: string | null, data: Record<string, unknown> | null) => roadmap().apply(op, kind, id, data))
  handle('pb:roadmap.import', async () => {
    const w = win()
    const opts: Electron.OpenDialogOptions = { title: 'Import a roadmap', properties: ['openFile'], filters: [{ name: 'Roadmap', extensions: ['json'] }] }
    const r = w ? await dialog.showOpenDialog(w, opts) : await dialog.showOpenDialog(opts)
    if (r.canceled || !r.filePaths.length) return false
    await roadmap().importFrom(await fsp.readFile(r.filePaths[0], 'utf8'))
    return true
  })
  handle('pb:roadmap.exportFile', (projectId?: string | null) => exportRoadmapFile(typeof projectId === 'string' && projectId ? projectId : null))
  handle('pb:roadmap.exportMarkdown', async () => {
    const doc = roadmap().current.doc
    const path = await askSavePath('Export roadmap as Markdown', safeName(doc.title, 'Roadmap'), '.md', { name: 'Markdown', extensions: ['md'] })
    if (!path) return null
    await writeAtomic(path, roadmapMarkdown(doc))
    return path
  })
  /** Merges a .roadmap.json into this roadmap; answers what was added, or null when cancelled. */
  handle('pb:roadmap.importExport', async () => {
    const w = win()
    const opts: Electron.OpenDialogOptions = { title: 'Import roadmap', properties: ['openFile'], filters: [ROADMAP_FILTER] }
    const r = w ? await dialog.showOpenDialog(w, opts) : await dialog.showOpenDialog(opts)
    if (r.canceled || !r.filePaths.length) return null
    const st = await fsp.stat(r.filePaths[0])
    if (st.size > 20 * 1024 * 1024) throw new Error('That file is over 20 MB; a roadmap export is much smaller.')
    const res = await roadmap().mergeFrom(parseExport(await fsp.readFile(r.filePaths[0], 'utf8')))
    return { added: res.added, projects: res.projects }
  })
  handle('pb:roadmap.chooseFolder', async (projectId: string) => {
    const w = win()
    // Starts in BaseWorks' RoadWorks folder when there is one.
    const opts: Electron.OpenDialogOptions = { title: 'Folder for this project\'s plan boards', defaultPath: (await suiteDataFolder()) ?? undefined, properties: ['openDirectory', 'createDirectory'] }
    const r = w ? await dialog.showOpenDialog(w, opts) : await dialog.showOpenDialog(opts)
    if (r.canceled || !r.filePaths.length) return null
    const folder = r.filePaths[0]
    const s = await loadSettings()
    if (!(s.roadmapFolders ?? []).some((f) => fold(f) === fold(folder))) await saveSettings({ roadmapFolders: [...(s.roadmapFolders ?? []), folder].slice(-200) })
    await roadmap().setFolder(projectId, folder)
    return folder
  })
  handle('pb:roadmap.clearFolder', (projectId: string) => roadmap().setFolder(projectId, null))
  handle('pb:roadmap.revealFolder', async (projectId: string) => {
    const f = roadmap().current.doc.projects[projectId]?.folder
    if (!f || !(await trusted(f))) throw new Error('This project has no plan-board folder.')
    const err = await shell.openPath(f)
    if (err) throw new Error(err)
  })
  handle('pb:roadmap.savePlanBoards', (projectId: string, boards: Board[]) => savePlanBoards(projectId, boards))
}
