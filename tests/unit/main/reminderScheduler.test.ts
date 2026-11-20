import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ReminderItem } from '../../../src/shared/api'
import { ReminderScheduler, MAX_DELAY } from '../../../src/main/reminderScheduler'

/** Local date constructor: month is 0-based like Date. */
function D(y: number, mo: number, day: number, h = 0, mi = 0, s = 0): Date {
  return new Date(y, mo, day, h, mi, s)
}

function item(taskId: string, at: Date, over: Partial<ReminderItem> = {}): ReminderItem {
  return { taskId, boardId: 'b1', nodeId: 'n1', title: taskId, body: '', at: at.toISOString(), ...over }
}

describe('ReminderScheduler', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(D(2026, 9, 12, 10, 0, 0))
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('exposes the 32-bit max delay constant', () => {
    expect(MAX_DELAY).toBe(2147483647)
  })

  it('fires at the right time and removes the item from pending', () => {
    const fire = vi.fn()
    const s = new ReminderScheduler(fire)
    s.schedule([item('a', D(2026, 9, 12, 10, 0, 5))])
    expect(s.pending()).toHaveLength(1)

    vi.advanceTimersByTime(4000)
    expect(fire).not.toHaveBeenCalled()

    vi.advanceTimersByTime(1000)
    expect(fire).toHaveBeenCalledTimes(1)
    expect(fire).toHaveBeenCalledWith(expect.objectContaining({ taskId: 'a' }))
    expect(s.pending()).toHaveLength(0)
  })

  it('ignores items whose time is at or before now', () => {
    const fire = vi.fn()
    const s = new ReminderScheduler(fire)
    s.schedule([item('past', D(2026, 9, 12, 9, 59, 59)), item('now', D(2026, 9, 12, 10, 0, 0))])
    expect(s.pending()).toHaveLength(0)

    vi.advanceTimersByTime(60_000)
    expect(fire).not.toHaveBeenCalled()
  })

  it('replaces previous timers on a new schedule', () => {
    const fire = vi.fn()
    const s = new ReminderScheduler(fire)
    s.schedule([item('old', D(2026, 9, 12, 10, 0, 5))])
    vi.advanceTimersByTime(2000)

    s.schedule([item('new', D(2026, 9, 12, 10, 0, 5))])
    vi.advanceTimersByTime(5000)
    expect(fire).toHaveBeenCalledTimes(1)
    expect(fire).toHaveBeenCalledWith(expect.objectContaining({ taskId: 'new' }))
  })

  it('keeps the earliest of duplicate taskIds in one schedule call', () => {
    const fire = vi.fn()
    const s = new ReminderScheduler(fire)
    s.schedule([item('dup', D(2026, 9, 12, 10, 0, 10)), item('dup', D(2026, 9, 12, 10, 0, 5))])
    expect(s.pending()).toHaveLength(1)
    expect(Date.parse(s.pending()[0].at)).toBe(D(2026, 9, 12, 10, 0, 5).getTime())

    vi.advanceTimersByTime(5000)
    expect(fire).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(10_000)
    expect(fire).toHaveBeenCalledTimes(1)
  })

  it('keeps a 30-day item pending and fires it once its time arrives', () => {
    const fire = vi.fn()
    const s = new ReminderScheduler(fire)
    // 30 days of elapsed time, not "Nov 11, 10:00 local": with a clock change in between (late October / early
    // November in most of Europe and North America) that wall-clock time is an hour more or less away.
    const thirtyDays = 30 * 24 * 60 * 60 * 1000
    const at = new Date(Date.now() + thirtyDays)
    s.schedule([item('far', at)])
    expect(s.pending()).toHaveLength(1)

    vi.advanceTimersByTime(thirtyDays - 1000)
    expect(fire).not.toHaveBeenCalled()

    vi.advanceTimersByTime(1000)
    expect(fire).toHaveBeenCalledTimes(1)
    expect(fire).toHaveBeenCalledWith(expect.objectContaining({ taskId: 'far' }))
    expect(s.pending()).toHaveLength(0)
  })

  it('fires a near item while a far item stays pending', () => {
    const fire = vi.fn()
    const s = new ReminderScheduler(fire)
    s.schedule([item('near', D(2026, 9, 12, 11, 0, 0)), item('far', D(2026, 10, 12, 10, 0, 0))])

    vi.advanceTimersByTime(60 * 60 * 1000)
    expect(fire).toHaveBeenCalledTimes(1)
    expect(fire).toHaveBeenCalledWith(expect.objectContaining({ taskId: 'near' }))
    expect(s.pending().map((i) => i.taskId)).toEqual(['far'])
  })

  it('dispose stops everything', () => {
    const fire = vi.fn()
    const s = new ReminderScheduler(fire)
    s.schedule([item('a', D(2026, 9, 12, 10, 0, 5))])
    s.dispose()
    expect(s.pending()).toHaveLength(0)

    vi.advanceTimersByTime(60_000)
    expect(fire).not.toHaveBeenCalled()
  })
})
