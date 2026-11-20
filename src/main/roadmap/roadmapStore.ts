import { promises as fsp, watch, type FSWatcher } from 'fs'
import { join } from 'path'
import { randomBytes } from 'crypto'
import { writeAtomic } from '../workspace/fsAtomic'
import {
  applyOp,
  starterRoadmap,
  parseRoadmap,
  RoadmapError,
  serializeRoadmap,
  setProjectFolder,
  type Kind,
  type Op,
  type RoadmapDoc
} from '../../shared/roadmap/model'
import { mergeExport, type ImportResult, type RoadmapExport } from '../../shared/roadmap/exchange'

export const ROADMAP_FILE = 'roadmap.json'

export interface RoadmapState {
  doc: RoadmapDoc
  /** Set when roadmap.json can't be read; `doc` is then the last good version. */
  error: string | null
}

const now = (): string => new Date().toISOString()
const newId = (kind: 'items' | 'phases'): string => (kind === 'items' ? 'i-' : 'p-') + randomBytes(5).toString('hex')

/**
 * The workspace's roadmap.json. Changes from the window and from agents queue here one at a time;
 * each re-reads the file first, so a hand edit made in between is never overwritten.
 */
export class RoadmapStore {
  readonly file: string
  private state: RoadmapState
  private queue: Promise<unknown> = Promise.resolve()
  private listeners = new Set<(s: RoadmapState) => void>()
  private watcher: FSWatcher | null = null
  private poll: ReturnType<typeof setInterval> | null = null
  private stamp = ''

  constructor(readonly root: string) {
    this.file = join(root, ROADMAP_FILE)
    this.state = { doc: starterRoadmap(now()), error: null }
  }

  get current(): RoadmapState {
    return this.state
  }

  onChange(cb: (s: RoadmapState) => void): () => void {
    this.listeners.add(cb)
    return () => this.listeners.delete(cb)
  }

  private emit(): void {
    for (const cb of this.listeners) {
      try {
        cb(this.state)
      } catch (e) {
        console.error('roadmap listener failed', e)
      }
    }
  }

  /** Reads the file (a missing file is an empty roadmap) and starts watching it. */
  async open(): Promise<RoadmapState> {
    await this.reload(true)
    try {
      this.watcher = watch(this.root, (_ev, name) => {
        if (!name || name.toString().toLowerCase() === ROADMAP_FILE) void this.reload(false)
      })
    } catch {
      // some network drives can't be watched: the poll below still notices changes
    }
    this.poll = setInterval(() => void this.reload(false), 2000)
    return this.state
  }

  close(): void {
    this.watcher?.close()
    this.watcher = null
    if (this.poll) clearInterval(this.poll)
    this.poll = null
    this.listeners.clear()
  }

  private async readStamp(): Promise<{ stamp: string; mtimeMs: number } | null> {
    try {
      const st = await fsp.stat(this.file)
      return { stamp: `${st.mtimeMs}:${st.size}`, mtimeMs: st.mtimeMs }
    } catch {
      return null
    }
  }

  /** Picks up outside edits. A file that doesn't parse is only reported once it has settled for a second. */
  private async reload(force: boolean): Promise<void> {
    const st = await this.readStamp()
    const stamp = st?.stamp ?? 'missing'
    if (!force && stamp === this.stamp) return
    if (!st) {
      this.stamp = stamp
      if (force) this.state = { doc: starterRoadmap(now()), error: null }
      return
    }
    try {
      const doc = parseRoadmap(await fsp.readFile(this.file, 'utf8'))
      this.stamp = stamp
      this.state = { doc, error: null }
    } catch (e) {
      if (!force && Date.now() - st.mtimeMs < 1000) return // probably still being written
      this.stamp = stamp
      this.state = { doc: this.state.doc, error: (e as Error).message }
    }
    this.emit()
  }

  private async readFresh(): Promise<RoadmapDoc> {
    try {
      return parseRoadmap(await fsp.readFile(this.file, 'utf8'))
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return starterRoadmap(now())
      throw e instanceof RoadmapError ? new RoadmapError(`${e.message} Fix the file first.`) : e
    }
  }

  private async write(doc: RoadmapDoc): Promise<void> {
    await writeAtomic(this.file, serializeRoadmap(doc))
    this.stamp = (await this.readStamp())?.stamp ?? ''
    this.state = { doc, error: null }
    this.emit()
  }

  private run<T>(job: () => Promise<T>): Promise<T> {
    const next = this.queue.then(job, job)
    this.queue = next.catch(() => undefined)
    return next
  }

  apply(op: Op, kind: Kind, id: string | null, data: Record<string, unknown> | null): Promise<string | null> {
    return this.run(async () => {
      const r = applyOp(await this.readFresh(), op, kind, id, data, { now: now(), newId })
      await this.write(r.doc)
      return r.id
    })
  }

  setFolder(projectId: string, folder: string | null): Promise<void> {
    return this.run(async () => this.write(setProjectFolder(await this.readFresh(), projectId, folder, now())))
  }

  /** Adds an exported roadmap or project next to what is there (fresh ids, taken names renamed), in one write. */
  mergeFrom(e: RoadmapExport): Promise<ImportResult> {
    return this.run(async () => {
      const r = mergeExport(await this.readFresh(), e, { now: now(), newId })
      await this.write(r.doc)
      return r
    })
  }

  /** Replaces the roadmap with a Development Roadmap file (or another workspace's roadmap.json). */
  importFrom(text: string): Promise<RoadmapDoc> {
    return this.run(async () => {
      const doc = parseRoadmap(text)
      // Folders on disk belong to the PC the file came from; board links to the workspace it came from. Older files
      // may also carry a sharing flag (`open`) that RoadWorks does not use.
      for (const p of Object.values(doc.projects)) {
        if (!p) continue
        delete p.folder
        delete p.boardId
        delete (p as { open?: unknown }).open
      }
      doc.updatedAt = now()
      await this.write(doc)
      return doc
    })
  }
}
