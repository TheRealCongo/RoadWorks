import { app, BrowserWindow, dialog, ipcMain, Notification, shell } from 'electron'
import { promises as fsp } from 'fs'
import { basename, join } from 'path'
import type { AppSettings, AssetInfo, FileFilter, OpenResult } from '../shared/api'
import type { Board, WorkspaceMeta } from '../shared/model'
import { migrateBoard } from '../shared/migrations'
import { startNotes, type StartNotes } from '../shared/changelog'
import { loadSettings, rememberWorkspace, saveSettings } from './settings'
import { fetchPreview } from './linkPreview'
import { allowPath, isAllowedPath, state } from './state'
import { WorkspaceStore } from './workspace/workspaceStore'
import { newWorkspaceFolder } from './workspace/paths'
import { writeAtomic } from './workspace/fsAtomic'
import { applyTraySetting } from './tray'
import { getThreadsRead, setThreadsRead } from './threadsRead'
import pkg from '../../package.json'
import { fetchVideoMeta } from './videoMeta'
import { openRoadmap } from './roadmap/ipc'
import { suiteDataFolder } from './launcher'

/** File types a board may open with their usual program. Anything else is only shown in Explorer. */
const OPENABLE = /\.(pdf|png|jpe?g|gif|webp|bmp|svg|avif|ico|tiff?|mp4|webm|mov|mkv|m4v|avi|mp3|wav|ogg|m4a|flac|aac|opus|txt|md|csv|tsv|log|json|xml|ya?ml|ini|cfg|conf|docx|xlsx|pptx|odt|ods|odp|rtf|glb|gltf|obj|fbx|stl|blend|zip|7z|rar)$/i

function store(): WorkspaceStore {
  if (!state.store) throw new Error('No workspace is open')
  return state.store
}

function win(): BrowserWindow | undefined {
  return state.win ?? BrowserWindow.getFocusedWindow() ?? undefined
}

/** CHANGELOG.md or WELCOME.md, shipped beside the app's resources (the repo's copy when not packaged). */
function shippedFile(name: 'CHANGELOG.md' | 'WELCOME.md'): string {
  return app.isPackaged ? join(process.resourcesPath, name) : join(__dirname, '../..', name)
}

function guardFile(p: string): string {
  if (typeof p !== 'string' || !isAllowedPath(p)) throw new Error('That file was not chosen in a dialog')
  return p
}

function handle<T extends unknown[], R>(channel: string, fn: (...args: T) => R | Promise<R>): void {
  ipcMain.handle(channel, (_e, ...args) => fn(...(args as T)))
}

export function registerIpc(): void {
  // app
  handle('pb:app.getSettings', () => loadSettings())
  handle('pb:app.setSettings', async (patch: Partial<AppSettings>) => {
    const s = await saveSettings(patch)
    if (patch.startWithWindows !== undefined && process.platform === 'win32') {
      app.setLoginItemSettings({ openAtLogin: patch.startWithWindows, args: ['--hidden'] })
    }
    if (patch.closeToTray !== undefined) applyTraySetting(patch.closeToTray)
    return s
  })
  handle('pb:app.pickFolder', async (title: string, inDataFolder?: boolean) => {
    const opts: Electron.OpenDialogOptions = { title, properties: ['openDirectory', 'createDirectory'] }
    if (inDataFolder === true) opts.defaultPath = (await suiteDataFolder()) ?? undefined
    const w = win()
    const r = w ? await dialog.showOpenDialog(w, opts) : await dialog.showOpenDialog(opts)
    if (r.canceled || r.filePaths.length === 0) return null
    allowPath(r.filePaths[0])
    return r.filePaths[0]
  })
  handle('pb:app.dataFolder', () => suiteDataFolder())
  handle('pb:app.pickFiles', async (filters?: FileFilter[], multi = true) => {
    const opts: Electron.OpenDialogOptions = {
      properties: multi ? ['openFile', 'multiSelections'] : ['openFile'],
      filters: filters && filters.length ? filters : undefined
    }
    const w = win()
    const r = w ? await dialog.showOpenDialog(w, opts) : await dialog.showOpenDialog(opts)
    if (r.canceled) return []
    r.filePaths.forEach(allowPath)
    return r.filePaths
  })
  handle('pb:app.saveDialog', async (defaultName: string, filters: FileFilter[]) => {
    const opts: Electron.SaveDialogOptions = { defaultPath: defaultName, filters }
    const w = win()
    const r = w ? await dialog.showSaveDialog(w, opts) : await dialog.showSaveDialog(opts)
    if (r.canceled || !r.filePath) return null
    allowPath(r.filePath)
    return r.filePath
  })
  handle('pb:app.openExternal', async (url: string) => {
    const u = new URL(url)
    if (!['http:', 'https:', 'mailto:'].includes(u.protocol)) throw new Error('Only web links can be opened')
    await shell.openExternal(url)
  })
  handle('pb:app.showItemInFolder', (p: string) => shell.showItemInFolder(p))
  handle('pb:app.version', () => pkg.version)
  // No version recorded yet: the welcome tour, recorded when the member finishes or skips it (the renderer saves
  // lastSeenVersion). An older version: What's new, marked seen as soon as it is handed out, so it never shows twice.
  handle('pb:app.whatsNew', async (): Promise<StartNotes | null> => {
    const last = (await loadSettings()).lastSeenVersion
    if (last === pkg.version) return null
    const read = (file: string): Promise<string> => fsp.readFile(file, 'utf8').catch(() => '')
    const notes = startNotes(last, pkg.version, await read(shippedFile('CHANGELOG.md')), await read(shippedFile('WELCOME.md')))
    if (notes?.kind !== 'welcome') await saveSettings({ lastSeenVersion: pkg.version })
    return notes
  })
  handle('pb:app.notify', (title: string, body: string) => {
    if (Notification.isSupported()) new Notification({ title, body }).show()
  })
  handle('pb:app.capturePage', async (rect: { x: number; y: number; width: number; height: number }) => {
    const w = win()
    if (!w) throw new Error('No window')
    const img = await w.webContents.capturePage({
      x: Math.round(rect.x),
      y: Math.round(rect.y),
      width: Math.max(1, Math.round(rect.width)),
      height: Math.max(1, Math.round(rect.height))
    })
    return new Uint8Array(img.toPNG())
  })
  ipcMain.on('pb:app.devtools', () => state.win?.webContents.toggleDevTools())
  ipcMain.on('pb:app.setTitle', (_e, title: string) => {
    state.win?.setTitle(title)
  })

  // workspace: folders must come from a folder dialog or the recent list.
  const guardWorkspace = async (root: string): Promise<string> => {
    if (typeof root !== 'string' || !root) throw new Error('No folder chosen')
    if (isAllowedPath(root) || process.env.RW_E2E === '1') return root
    const s = await loadSettings()
    const known = [...s.recent, s.lastWorkspace].filter(Boolean).map((r) => (process.platform === 'win32' ? r!.toLowerCase() : r))
    if (known.includes(process.platform === 'win32' ? root.toLowerCase() : root)) return root
    throw new Error('Choose the workspace folder with Open a workspace')
  }
  const createWorkspace = async (root: string, name: string): Promise<OpenResult> => {
    const s = await WorkspaceStore.create(root, name)
    state.store = s
    await rememberWorkspace(root)
    const r = await s.open()
    await openRoadmap(root)
    return r
  }
  handle('pb:workspace.create', async (root: string, name: string) => createWorkspace(await guardWorkspace(root), name))
  // Installed by BaseWorks: the renderer sends only a name; main makes the folder directly inside DataFolder.
  handle('pb:workspace.createInDataFolder', async (name: string) => {
    const data = await suiteDataFolder()
    if (!data) throw new Error('BaseWorks has not set up a RoadWorks folder on this PC.')
    if (typeof name !== 'string' || !name.trim()) throw new Error('Name the workspace')
    return createWorkspace(await newWorkspaceFolder(data, name), name.trim())
  })
  handle('pb:workspace.open', async (root: string) => {
    await guardWorkspace(root)
    const s = new WorkspaceStore(root)
    const r = await s.open()
    if (state.store && state.store !== s) await state.store.drain()
    state.store = s
    await rememberWorkspace(root)
    await openRoadmap(root)
    return r
  })
  handle('pb:workspace.saveMeta', (m: WorkspaceMeta) => store().saveMeta(m))
  handle('pb:workspace.reveal', () => shell.openPath(store().root).then(() => undefined))

  // boards
  handle('pb:board.save', (b: Board) => store().saveBoard(migrateBoard(b)))
  handle('pb:board.deleteFile', (id: string) => store().deleteBoardFile(id))

  // snapshots
  handle('pb:snapshot.list', (boardId: string) => store().snapshots.list(boardId))
  handle('pb:snapshot.read', (boardId: string, file: string) => store().snapshots.read(boardId, file))
  handle('pb:snapshot.take', async (b: Board) => {
    await store().snapshots.maybeSnapshot(migrateBoard(b), true)
  })

  // assets
  const importPathList = async (paths: string[]): Promise<AssetInfo[]> => {
    const out: AssetInfo[] = []
    for (const p of paths) {
      const st = await fsp.stat(p)
      if (st.isFile()) out.push(await store().assets.importFile(p))
    }
    return out
  }
  // Paths typed by the renderer must have been picked in a dialog this session.
  handle('pb:asset.importPaths', async (paths: string[]) => {
    for (const p of paths) guardFile(p)
    return importPathList(paths)
  })
  // Paths of dropped/pasted File objects, resolved by the preload (web content cannot forge them).
  ipcMain.handle('pb:asset.importDropped', (_e, paths: string[]) => importPathList(paths.filter((p) => typeof p === 'string' && p.length > 0)))
  handle('pb:asset.importBytes', (bytes: Uint8Array, name: string) => store().assets.importBytes(new Uint8Array(bytes), basename(name || 'pasted')))
  handle('pb:asset.reveal', async (id: string) => {
    const p = await store().assets.pathOf(id)
    if (p) shell.showItemInFolder(p)
  })
  handle('pb:asset.openWith', async (id: string) => {
    const p = await store().assets.pathOf(id)
    if (!p) throw new Error('File is missing from the workspace')
    // Never run programs straight from a board (a shared package could carry one): show it instead.
    if (!OPENABLE.test(p)) {
      shell.showItemInFolder(p)
      throw new Error('For safety RoadWorks only opens documents, images and media. The file is shown in Explorer instead.')
    }
    const err = await shell.openPath(p)
    if (err) throw new Error(err)
  })
  handle('pb:asset.unused', (referenced: string[]) => store().assets.unused(new Set(referenced)))
  handle('pb:asset.trash', async (ids: string[]) => {
    for (const id of ids) {
      const p = await store().assets.pathOf(id)
      if (p) await shell.trashItem(p)
    }
  })
  handle('pb:asset.exportTo', async (id: string, ext: string, defaultName: string) => {
    const p = await store().assets.pathOf(id)
    if (!p) throw new Error('File is missing from the workspace')
    const w = win()
    const opts: Electron.SaveDialogOptions = { defaultPath: defaultName, filters: ext ? [{ name: ext.toUpperCase(), extensions: [ext] }] : [] }
    const r = w ? await dialog.showSaveDialog(w, opts) : await dialog.showSaveDialog(opts)
    if (r.canceled || !r.filePath) return false
    await fsp.copyFile(p, r.filePath)
    return true
  })

  // link previews
  handle('pb:link.preview', (url: string) => fetchPreview(url))
  handle('pb:video.meta', (url: string) => fetchVideoMeta(url))

  // threads read state
  handle('pb:threads.getRead', () => getThreadsRead())
  handle('pb:threads.setRead', (threadId: string, iso: string) => setThreadsRead(threadId, iso))

  // files chosen in dialogs
  handle('pb:file.writeBytes', (p: string, bytes: Uint8Array) => writeAtomic(guardFile(p), new Uint8Array(bytes)))
  handle('pb:file.writeText', (p: string, text: string) => writeAtomic(guardFile(p), text))
  handle('pb:file.readBytes', async (p: string) => new Uint8Array(await fsp.readFile(guardFile(p))))
  handle('pb:file.readText', (p: string) => fsp.readFile(guardFile(p), 'utf8'))
}
