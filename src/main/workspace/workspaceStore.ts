import { promises as fsp } from 'fs'
import { join } from 'path'
import { promisify } from 'util'
import { gzip as gzipCb } from 'zlib'
import { Board, WorkspaceMeta, createBoard, createWorkspaceMeta } from '../../shared/model'
import { migrateBoard, migrateWorkspace } from '../../shared/migrations'
import type { OpenResult, RecoveredBoard } from '../../shared/api'
import { writeAtomic } from './fsAtomic'
import { Snapshots } from './snapshots'
import { Assets } from './assets'
import { validBoardId } from './paths'

const gzip = promisify(gzipCb)

const CORRUPT = '.corrupt-'
const IO_RETRY_MS = [100, 250, 500, 1000, 2000]

export class WorkspaceExistsError extends Error {
  constructor(root: string) {
    super(`This folder already has a workspace (${root}). Open it instead.`)
    this.name = 'WorkspaceExistsError'
  }
}

/** Reads a file, retrying transient Windows locks (OneDrive, antivirus). Throws the last I/O error. */
async function readWithRetry(file: string): Promise<string> {
  let last: unknown
  for (let i = 0; i <= IO_RETRY_MS.length; i++) {
    try {
      return await fsp.readFile(file, 'utf8')
    } catch (e) {
      last = e
      if (i < IO_RETRY_MS.length) await new Promise((r) => setTimeout(r, IO_RETRY_MS[i]))
    }
  }
  throw last
}

function winStamp(d: Date): string {
  return d.toISOString().replace(/[:.]/g, '-')
}

export class WorkspaceStore {
  readonly root: string
  readonly snapshots: Snapshots
  readonly assets: Assets
  /** Serializes writes per file so overlapping saves never race on the same .tmp. */
  private queues = new Map<string, Promise<void>>()

  constructor(root: string) {
    this.root = root
    this.snapshots = new Snapshots(root)
    this.assets = new Assets(root)
  }

  static async create(root: string, name: string): Promise<WorkspaceStore> {
    // Never overwrite an existing workspace: its board tree would vanish.
    const existing = await fsp.stat(join(root, 'workspace.json')).then(() => true, () => false)
    if (existing) throw new WorkspaceExistsError(root)
    await Promise.all(
      ['boards', 'assets', 'snapshots', 'templates'].map((sub) =>
        fsp.mkdir(join(root, sub), { recursive: true })
      )
    )
    const store = new WorkspaceStore(root)
    const board = createBoard(name, null)
    const meta = createWorkspaceMeta(name, board.id)
    await writeAtomic(store.boardFile(board.id), JSON.stringify(board, null, 2))
    await store.saveMeta(meta)
    return store
  }

  async open(): Promise<OpenResult> {
    const wsFile = join(this.root, 'workspace.json')
    let raw: string
    try {
      raw = await fsp.readFile(wsFile, 'utf8')
    } catch {
      throw new Error(`workspace.json not found: ${wsFile}`)
    }

    let meta: WorkspaceMeta
    try {
      meta = migrateWorkspace(JSON.parse(raw))
    } catch (e) {
      throw new Error(`workspace.json is invalid: ${(e as Error).message}`)
    }

    const boardsDir = join(this.root, 'boards')
    await fsp.mkdir(boardsDir, { recursive: true })
    const names = (await fsp.readdir(boardsDir)).filter(
      (n) => n.endsWith('.json') && !n.endsWith('.tmp') && !n.includes(CORRUPT)
    )

    const boards: Board[] = []
    const recovered: RecoveredBoard[] = []
    const unreadable: { boardId: string; error: string }[] = []
    const seen = new Set<string>()

    for (const name of names) {
      const fileId = name.slice(0, -'.json'.length)
      if (!validBoardId(fileId)) continue
      const full = join(boardsDir, name)
      let text: string
      try {
        text = await readWithRetry(full)
      } catch (e) {
        // Locked or offline (e.g. a OneDrive placeholder): leave the file alone and report it.
        unreadable.push({ boardId: fileId, error: (e as Error).message })
        continue
      }
      let board: Board | null = null
      try {
        board = migrateBoard(JSON.parse(text))
      } catch {
        board = null
      }
      if (board) {
        boards.push(board)
        seen.add(board.id)
        continue
      }

      // The file parsed badly: keep it aside and restore the newest snapshot that reads.
      const movedTo = join(boardsDir, `${fileId}${CORRUPT}${winStamp(new Date())}.json`)
      try {
        await fsp.rename(full, movedTo)
      } catch {
        await fsp.copyFile(full, movedTo).catch(() => {})
      }

      let from: 'snapshot' | 'empty' = 'empty'
      let restored: Board | null = null
      for (const snap of await this.snapshots.list(fileId).catch(() => [])) {
        try {
          restored = await this.snapshots.read(fileId, snap.file)
          break
        } catch {
          restored = null
        }
      }
      if (restored) {
        from = 'snapshot'
      } else {
        restored = createBoard('Recovered board', fileId === meta.rootBoardId ? null : meta.rootBoardId, fileId)
      }

      boards.push(restored)
      seen.add(fileId)
      recovered.push({ boardId: fileId, from, movedTo })
      await writeAtomic(this.boardFile(restored.id), JSON.stringify(restored, null, 2))
    }

    if (!seen.has(meta.rootBoardId) && validBoardId(meta.rootBoardId)) {
      const rootBoard = createBoard(meta.name, null, meta.rootBoardId)
      boards.push(rootBoard)
      seen.add(meta.rootBoardId)
      await writeAtomic(this.boardFile(rootBoard.id), JSON.stringify(rootBoard, null, 2))
    }

    return { root: this.root, meta, boards, recovered, unreadable }
  }

  private enqueue(key: string, job: () => Promise<void>): Promise<void> {
    const prev = this.queues.get(key) ?? Promise.resolve()
    const next = prev.catch(() => {}).then(job)
    this.queues.set(key, next)
    void next.finally(() => {
      if (this.queues.get(key) === next) this.queues.delete(key)
    }).catch(() => {})
    return next
  }

  async saveBoard(b: Board): Promise<void> {
    if (!validBoardId(b.id)) throw new Error(`invalid board id: ${b.id}`)
    await this.enqueue(b.id, async () => {
      await writeAtomic(this.boardFile(b.id), JSON.stringify(b, null, 2))
      try {
        await this.snapshots.maybeSnapshot(b)
      } catch {
        // snapshots are best-effort and must never block a save
      }
    })
  }

  /** Waits for every queued write. */
  async drain(): Promise<void> {
    await Promise.all([...this.queues.values()].map((p) => p.catch(() => {})))
  }

  async deleteBoardFile(id: string): Promise<void> {
    if (!validBoardId(id)) throw new Error(`invalid board id: ${id}`)
    await this.enqueue(id, () => this.deleteNow(id))
  }

  private async deleteNow(id: string): Promise<void> {
    const file = this.boardFile(id)
    let content: Buffer | null = null
    try {
      content = await fsp.readFile(file)
    } catch {
      content = null
    }
    if (content) {
      const dest = join(this.root, 'snapshots', id, `deleted-${winStamp(new Date())}.json.gz`)
      await writeAtomic(dest, await gzip(content))
    }
    await fsp.rm(file, { force: true })
  }

  async saveMeta(m: WorkspaceMeta): Promise<void> {
    await this.enqueue('workspace.json', () => writeAtomic(join(this.root, 'workspace.json'), JSON.stringify(m, null, 2)))
  }

  private boardFile(id: string): string {
    return join(this.root, 'boards', `${id}.json`)
  }
}
