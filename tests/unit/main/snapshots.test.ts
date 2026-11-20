import { describe, it, expect } from 'vitest'
import { readdirSync } from 'fs'
import { join } from 'path'
import { Snapshots, selectToKeep } from '../../../src/main/workspace/snapshots'
import { createBoard } from '../../../src/shared/model'
import { tmpRoot } from './tmp'

const H = 3600_000
const D = 24 * H

describe('selectToKeep', () => {
  const now = new Date('2026-10-13T12:00:00Z')
  it('keeps everything from the last 24 hours', () => {
    const times = [1, 2, 5, 23].map((h) => new Date(now.getTime() - h * H))
    expect(selectToKeep(times, now)).toEqual(new Set([0, 1, 2, 3]))
  })
  it('keeps only the newest per day between 1 and 30 days old', () => {
    const t0 = new Date(now.getTime() - 3 * D) // newest of that day
    const t1 = new Date(now.getTime() - 3 * D - 2 * H) // same UTC day, older
    const t2 = new Date(now.getTime() - 10 * D)
    const keep = selectToKeep([t1, t0, t2], now)
    expect(keep.has(1)).toBe(true)
    expect(keep.has(0)).toBe(false)
    expect(keep.has(2)).toBe(true)
  })
  it('keeps only the newest per ISO week beyond 30 days', () => {
    const a = new Date('2026-08-05T10:00:00Z') // Wed, week 32
    const b = new Date('2026-08-06T10:00:00Z') // Thu, week 32 (newer)
    const c = new Date('2026-07-01T10:00:00Z') // week 27
    const keep = selectToKeep([a, b, c], now)
    expect(keep).toEqual(new Set([1, 2]))
  })
})

describe('Snapshots', () => {
  it('maybeSnapshot only snapshots after 10 minutes unless forced', async () => {
    let t = new Date('2026-10-13T12:00:00Z')
    const root = tmpRoot()
    const s = new Snapshots(root, () => t)
    const b = createBoard('S', null)
    expect(await s.maybeSnapshot(b)).toBe(true) // first ever
    t = new Date(t.getTime() + 5 * 60_000)
    expect(await s.maybeSnapshot(b)).toBe(false)
    t = new Date(t.getTime() + 6 * 60_000)
    expect(await s.maybeSnapshot(b)).toBe(true)
    expect(await s.maybeSnapshot(b, true)).toBe(true)
    const list = await s.list(b.id)
    expect(list).toHaveLength(3)
    expect(list[0].time >= list[1].time).toBe(true) // newest first
    const files = readdirSync(join(root, 'snapshots', b.id))
    expect(files.every((f) => f.endsWith('.json.gz') && !/[:<>"|?*]/.test(f))).toBe(true)
  })

  it('read and latest return the board', async () => {
    const root = tmpRoot()
    const s = new Snapshots(root)
    const b = createBoard('Snap', null)
    await s.maybeSnapshot(b, true)
    const [info] = await s.list(b.id)
    expect((await s.read(b.id, info.file)).title).toBe('Snap')
    expect((await s.latest(b.id))!.title).toBe('Snap')
    expect(await s.latest('nope')).toBeNull()
  })

  it('read rejects path traversal', async () => {
    const s = new Snapshots(tmpRoot())
    await expect(s.read('abc', '../../workspace.json')).rejects.toThrow()
  })
})
