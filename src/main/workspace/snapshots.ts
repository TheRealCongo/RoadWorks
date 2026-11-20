import { existsSync } from 'fs'
import { promises as fsp } from 'fs'
import { join } from 'path'
import { promisify } from 'util'
import { gzip as gzipCb, gunzip as gunzipCb } from 'zlib'
import { Board } from '../../shared/model'
import { migrateBoard } from '../../shared/migrations'
import type { SnapshotInfo } from '../../shared/api'
import { writeAtomic } from './fsAtomic'
import { insideRoot, validBoardId } from './paths'

export type { SnapshotInfo }

const gzip = promisify(gzipCb)
const gunzip = promisify(gunzipCb)

const HOUR = 3600_000
const DAY = 24 * HOUR
const MONTH = 30 * DAY
const MIN_GAP = 10 * 60_000

/** UTC calendar day key, e.g. 2026-10-13. */
function dayKey(d: Date): string {
  return d.toISOString().slice(0, 10)
}

/** ISO-8601 week key, e.g. 2026-W42 (week years differ at year boundaries). */
function weekKey(d: Date): string {
  const date = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()))
  const dayNum = date.getUTCDay() || 7
  date.setUTCDate(date.getUTCDate() + 4 - dayNum)
  const year = date.getUTCFullYear()
  const yearStart = Date.UTC(year, 0, 1)
  const week = Math.ceil(((date.getTime() - yearStart) / DAY + 1) / 7)
  return `${year}-W${String(week).padStart(2, '0')}`
}

/**
 * Returns the indexes into `times` that should be kept:
 * - all entries from the last 24 h;
 * - the newest entry per UTC calendar day for 24 h .. 30 days;
 * - the newest entry per ISO week (UTC) beyond 30 days.
 */
export function selectToKeep(times: Date[], now: Date): Set<number> {
  const keep = new Set<number>()
  const nowMs = now.getTime()
  const byDay = new Map<string, { index: number; ms: number }>()
  const byWeek = new Map<string, { index: number; ms: number }>()

  for (let i = 0; i < times.length; i++) {
    const t = times[i]
    const ms = t.getTime()
    const age = nowMs - ms
    if (age <= DAY) {
      keep.add(i)
    } else if (age <= MONTH) {
      const key = dayKey(t)
      const best = byDay.get(key)
      if (!best || ms > best.ms) byDay.set(key, { index: i, ms })
    } else {
      const key = weekKey(t)
      const best = byWeek.get(key)
      if (!best || ms > best.ms) byWeek.set(key, { index: i, ms })
    }
  }
  for (const { index } of byDay.values()) keep.add(index)
  for (const { index } of byWeek.values()) keep.add(index)
  return keep
}

const STAMP = /^(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})-(\d{3})Z(?:-(\d+))?\.json\.gz$/

interface Listed {
  info: SnapshotInfo
  ms: number
  suffix: number
}

export class Snapshots {
  private readonly root: string
  private readonly now: () => Date
  /** Last snapshot time per board, so a save does not list the folder every time. */
  private last = new Map<string, number>()

  constructor(root: string, now: () => Date = () => new Date()) {
    this.root = root
    this.now = now
  }

  private dir(boardId: string): string {
    return join(this.root, 'snapshots', boardId)
  }

  private stamp(d: Date): string {
    return d.toISOString().replace(/[:.]/g, '-')
  }

  private parse(name: string): { time: Date; suffix: number } | null {
    const m = STAMP.exec(name)
    if (!m) return null
    const iso = `${m[1]}T${m[2]}:${m[3]}:${m[4]}.${m[5]}Z`
    const time = new Date(iso)
    if (Number.isNaN(time.getTime())) return null
    return { time, suffix: m[6] ? Number(m[6]) : 0 }
  }

  async maybeSnapshot(b: Board, force = false): Promise<boolean> {
    if (!validBoardId(b.id)) throw new Error(`invalid board id: ${b.id}`)
    if (!force) {
      let newest = this.last.get(b.id)
      if (newest === undefined) {
        const previous = await this.list(b.id)
        newest = previous.length > 0 ? new Date(previous[0].time).getTime() : -Infinity
        this.last.set(b.id, newest)
      }
      if (this.now().getTime() - newest < MIN_GAP) return false
    }
    const dir = this.dir(b.id)
    await fsp.mkdir(dir, { recursive: true })
    const stamp = this.stamp(this.now())
    let name = `${stamp}.json.gz`
    for (let n = 1; existsSync(join(dir, name)); n++) name = `${stamp}-${n}.json.gz`
    const data = await gzip(Buffer.from(JSON.stringify(b), 'utf8'))
    await writeAtomic(join(dir, name), data)
    this.last.set(b.id, this.now().getTime())
    await this.prune(b.id)
    return true
  }

  async list(boardId: string): Promise<SnapshotInfo[]> {
    if (!validBoardId(boardId)) return []
    const dir = this.dir(boardId)
    let names: string[]
    try {
      names = await fsp.readdir(dir)
    } catch {
      return []
    }
    const out: Listed[] = []
    for (const name of names) {
      if (!name.endsWith('.json.gz') || name.startsWith('deleted-')) continue
      const parsed = this.parse(name)
      if (!parsed) continue
      let size = 0
      try {
        size = (await fsp.stat(join(dir, name))).size
      } catch {
        continue
      }
      out.push({
        info: { boardId, file: name, time: parsed.time.toISOString(), size },
        ms: parsed.time.getTime(),
        suffix: parsed.suffix
      })
    }
    out.sort((a, b) => b.ms - a.ms || b.suffix - a.suffix)
    return out.map((e) => e.info)
  }

  async read(boardId: string, file: string): Promise<Board> {
    if (!validBoardId(boardId)) throw new Error(`invalid board id: ${boardId}`)
    if (file.includes('/') || file.includes('\\') || file.includes('..')) {
      throw new Error(`invalid snapshot file: ${file}`)
    }
    const dir = this.dir(boardId)
    const full = join(dir, file)
    if (!insideRoot(dir, full)) throw new Error(`invalid snapshot file: ${file}`)
    const raw = await gunzip(await fsp.readFile(full))
    return migrateBoard(JSON.parse(raw.toString('utf8')))
  }

  async latest(boardId: string): Promise<Board | null> {
    const items = await this.list(boardId)
    if (items.length === 0) return null
    return this.read(boardId, items[0].file)
  }

  async prune(boardId: string): Promise<number> {
    if (!validBoardId(boardId)) return 0
    const dir = this.dir(boardId)
    let names: string[]
    try {
      names = await fsp.readdir(dir)
    } catch {
      return 0
    }
    const entries: { file: string; time: Date }[] = []
    for (const name of names) {
      if (!name.endsWith('.json.gz') || name.startsWith('deleted-')) continue
      const parsed = this.parse(name)
      if (parsed) entries.push({ file: name, time: parsed.time })
    }
    const keep = selectToKeep(
      entries.map((e) => e.time),
      this.now()
    )
    let deleted = 0
    for (let i = 0; i < entries.length; i++) {
      if (keep.has(i)) continue
      try {
        await fsp.rm(join(dir, entries[i].file), { force: true })
        deleted++
      } catch {
        // ignore; keep pruning the rest
      }
    }
    return deleted
  }
}
