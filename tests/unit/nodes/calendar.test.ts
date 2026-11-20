import { describe, it, expect } from 'vitest'
import {
  eventsOnDay,
  fromYmd,
  monthGrid,
  moveEvent,
  shiftCursor,
  tasksOnDay,
  toYmd,
  weekDays,
  type CalEvent
} from '../../../src/renderer/nodes/calendar/calendarMath'

function ev(over: Partial<CalEvent> = {}): CalEvent {
  return { id: 'e', title: '', start: '2026-10-12', end: '2026-10-12', allDay: true, ...over }
}

describe('toYmd / fromYmd', () => {
  it('round-trips local dates', () => {
    expect(toYmd(new Date(2026, 9, 15, 10, 30))).toBe('2026-10-15')
    expect(fromYmd('2026-10-15')!.getTime()).toBe(new Date(2026, 9, 15).getTime())
  })
  it('rejects invalid strings', () => {
    expect(fromYmd('2026-13-40')).toBeNull()
    expect(fromYmd('garbage')).toBeNull()
    expect(fromYmd('2026-10')).toBeNull()
  })
})

describe('monthGrid', () => {
  it('returns 42 cells Monday-first covering the month', () => {
    const grid = monthGrid('2026-10-15')
    expect(grid).toHaveLength(42)
    expect(grid[0]).toBe('2026-09-28') // Monday on or before Oct 1
    expect(grid[41]).toBe('2026-11-08')
    for (let i = 0; i < 42; i += 7) expect(fromYmd(grid[i])!.getDay()).toBe(1)
    for (let d = 1; d <= 31; d++) expect(grid).toContain(`2026-10-${String(d).padStart(2, '0')}`)
  })
})

describe('weekDays', () => {
  it('returns the 7 days of the cursor week Monday-first', () => {
    expect(weekDays('2026-10-15')).toEqual([
      '2026-10-12',
      '2026-10-13',
      '2026-10-14',
      '2026-10-15',
      '2026-10-16',
      '2026-10-17',
      '2026-10-18'
    ])
  })
  it('starts on Monday even from a Sunday', () => {
    expect(weekDays('2026-10-18')[0]).toBe('2026-10-12')
  })
})

describe('eventsOnDay', () => {
  it('matches all-day events by inclusive date range', () => {
    const all = [ev({ start: '2026-10-12', end: '2026-10-14' })]
    expect(eventsOnDay(all, '2026-10-11')).toHaveLength(0)
    expect(eventsOnDay(all, '2026-10-12')).toHaveLength(1)
    expect(eventsOnDay(all, '2026-10-14')).toHaveLength(1)
    expect(eventsOnDay(all, '2026-10-15')).toHaveLength(0)
  })
  it('matches timed events on every local date they span', () => {
    const timed = [
      ev({
        allDay: false,
        start: new Date(2026, 9, 12, 23, 0).toISOString(),
        end: new Date(2026, 9, 13, 1, 0).toISOString()
      })
    ]
    expect(eventsOnDay(timed, '2026-10-12')).toHaveLength(1)
    expect(eventsOnDay(timed, '2026-10-13')).toHaveLength(1)
    expect(eventsOnDay(timed, '2026-10-11')).toHaveLength(0)
  })
  it('buckets timed events by local date, not UTC', () => {
    const timed = [
      ev({
        allDay: false,
        start: new Date(2026, 9, 20, 8, 0).toISOString(),
        end: new Date(2026, 9, 20, 9, 0).toISOString()
      })
    ]
    expect(eventsOnDay(timed, '2026-10-20')).toHaveLength(1)
    expect(eventsOnDay(timed, '2026-10-19')).toHaveLength(0)
  })
})

describe('tasksOnDay', () => {
  it('matches all-day and datetime dues by local date', () => {
    const tasks = [
      { due: '2026-10-20' },
      { due: new Date(2026, 9, 20, 15, 30).toISOString() },
      { due: new Date(2026, 9, 19, 23, 30).toISOString() },
      {}
    ]
    expect(tasksOnDay(tasks, '2026-10-20').map((t) => t.due)).toEqual([
      '2026-10-20',
      new Date(2026, 9, 20, 15, 30).toISOString()
    ])
    expect(tasksOnDay(tasks, '2026-10-19').map((t) => t.due)).toEqual([
      new Date(2026, 9, 19, 23, 30).toISOString()
    ])
    expect(tasksOnDay(tasks, '2026-10-21')).toHaveLength(0)
  })
  it('ignores missing and invalid dues', () => {
    expect(tasksOnDay([{}, { due: 'garbage' }], '2026-10-20')).toHaveLength(0)
  })
})

describe('moveEvent', () => {
  it('moves an all-day event keeping its span', () => {
    expect(moveEvent(ev({ start: '2026-10-12', end: '2026-10-14' }), '2026-10-20')).toMatchObject({
      start: '2026-10-20',
      end: '2026-10-22'
    })
  })
  it('moves a single-day all-day event', () => {
    expect(moveEvent(ev({ start: '2026-10-12' }), '2026-10-20')).toMatchObject({
      start: '2026-10-20',
      end: '2026-10-20'
    })
  })
  it('moves a timed event keeping its duration and clock time', () => {
    const moved = moveEvent(
      ev({
        allDay: false,
        start: new Date(2026, 9, 12, 9, 30).toISOString(),
        end: new Date(2026, 9, 12, 10, 45).toISOString()
      }),
      '2026-10-20'
    )
    const s = new Date(moved.start)
    const e = new Date(moved.end)
    expect([s.getFullYear(), s.getMonth(), s.getDate()]).toEqual([2026, 9, 20])
    expect([s.getHours(), s.getMinutes()]).toEqual([9, 30])
    expect([e.getFullYear(), e.getMonth(), e.getDate()]).toEqual([2026, 9, 20])
    expect([e.getHours(), e.getMinutes()]).toEqual([10, 45])
  })
  it('returns a new object and leaves the input untouched', () => {
    const original = ev({ start: '2026-10-12', end: '2026-10-14' })
    const moved = moveEvent(original, '2026-10-20')
    expect(moved).not.toBe(original)
    expect(original.start).toBe('2026-10-12')
  })
})

describe('shiftCursor', () => {
  it('shifts month by one preserving the day, clamped to month length', () => {
    expect(shiftCursor('2026-10-15', 'month', 1)).toBe('2026-11-15')
    expect(shiftCursor('2026-10-15', 'month', -1)).toBe('2026-09-15')
    expect(shiftCursor('2026-10-31', 'month', 1)).toBe('2026-11-30')
    expect(shiftCursor('2026-01-31', 'month', -1)).toBe('2025-12-31')
  })
  it('shifts week by 7 days', () => {
    expect(shiftCursor('2026-10-15', 'week', 1)).toBe('2026-10-22')
    expect(shiftCursor('2026-10-15', 'week', -1)).toBe('2026-10-08')
  })
  it('shifts agenda by 30 days', () => {
    expect(shiftCursor('2026-10-15', 'agenda', 1)).toBe('2026-11-14')
    expect(shiftCursor('2026-10-15', 'agenda', -1)).toBe('2026-09-15')
  })
})
