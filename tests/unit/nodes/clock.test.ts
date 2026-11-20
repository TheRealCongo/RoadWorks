import { describe, it, expect } from 'vitest'
import {
  dayOffset,
  formatDuration,
  pomodoroLeft,
  stopwatchElapsed,
  zoneLabel,
  type PomoData,
  type StopwatchData
} from '../../../src/renderer/nodes/clock/clockMath'

const MIN = 60 * 1000
const DAY = 24 * 60 * MIN

describe('formatDuration', () => {
  it('formats sub-day durations as H:MM:SS', () => {
    expect(formatDuration(0)).toBe('0:00:00')
    expect(formatDuration(1000)).toBe('0:00:01')
    expect(formatDuration(59 * 1000)).toBe('0:00:59')
    expect(formatDuration(60 * 1000)).toBe('0:01:00')
    expect(formatDuration(60 * MIN)).toBe('1:00:00')
    expect(formatDuration((60 * 60 + 61) * 1000)).toBe('1:01:01')
    expect(formatDuration((23 * 60 * 60 + 59 * 60 + 59) * 1000)).toBe('23:59:59')
  })
  it('formats day-and-up durations as D d HH:MM:SS', () => {
    expect(formatDuration(DAY)).toBe('1 d 00:00:00')
    expect(formatDuration(DAY + 60 * MIN + 61 * 1000)).toBe('1 d 01:01:01')
  })
  it('clamps negative values to zero', () => {
    expect(formatDuration(-5)).toBe('0:00:00')
  })
})

describe('zoneLabel', () => {
  it('labels UTC as Zulu', () => {
    expect(zoneLabel('UTC')).toBe('Zulu')
  })
  it('labels the local zone', () => {
    expect(zoneLabel('local')).toBe('Local')
  })
  it('derives the city name and replaces underscores', () => {
    expect(zoneLabel('Europe/New_York')).toBe('New York')
    expect(zoneLabel('Asia/Tokyo')).toBe('Tokyo')
  })
  it('falls back to the raw value without a slash', () => {
    expect(zoneLabel('Foo')).toBe('Foo')
  })
})

describe('dayOffset', () => {
  it('is zero for the local zone', () => {
    expect(dayOffset('local', new Date(2026, 9, 12, 12, 0))).toBe(0)
    expect(dayOffset('local', new Date(2026, 0, 1, 0, 30))).toBe(0)
  })
  it('matches the UTC date difference computed independently', () => {
    const now = new Date(2026, 9, 12, 12, 0)
    const localDay = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())
    const utcDay = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
    expect(dayOffset('UTC', now)).toBe(Math.round((utcDay - localDay) / DAY))
  })
  it('matches the Intl-computed date difference for named zones', () => {
    const now = new Date(2026, 9, 12, 12, 0)
    expect(dayOffset('Pacific/Kiritimati', now)).toBe(intlOffset('Pacific/Kiritimati', now))
    expect(dayOffset('America/New_York', now)).toBe(intlOffset('America/New_York', now))
  })
})

describe('stopwatchElapsed', () => {
  it('returns accumulatedMs when not running', () => {
    expect(stopwatchElapsed({ accumulatedMs: 5000, laps: [] }, Date.now())).toBe(5000)
  })
  it('adds the running delta while running', () => {
    const sw: StopwatchData = { accumulatedMs: 5000, laps: [], startedAt: new Date(2026, 9, 12, 10, 0, 0).toISOString() }
    expect(stopwatchElapsed(sw, new Date(2026, 9, 12, 10, 0, 30).getTime())).toBe(35000)
  })
  it('clamps a backwards clock to the accumulated value', () => {
    const sw: StopwatchData = { accumulatedMs: 5000, laps: [], startedAt: new Date(2026, 9, 12, 10, 0, 0).toISOString() }
    expect(stopwatchElapsed(sw, new Date(2026, 9, 12, 9, 0, 0).getTime())).toBe(5000)
  })
})

describe('pomodoroLeft', () => {
  it('returns the full work length before starting', () => {
    const pomo: PomoData = { workMin: 25, breakMin: 5, phase: 'work' }
    expect(pomodoroLeft(pomo, Date.now())).toBe(25 * MIN)
  })
  it('returns the full break length for the break phase', () => {
    const pomo: PomoData = { workMin: 25, breakMin: 5, phase: 'break' }
    expect(pomodoroLeft(pomo, Date.now())).toBe(5 * MIN)
  })
  it('returns the paused remainder', () => {
    const pomo: PomoData = { workMin: 25, breakMin: 5, phase: 'work', pausedLeftMs: 123000 }
    expect(pomodoroLeft(pomo, Date.now())).toBe(123000)
  })
  it('counts down from endsAt and clamps at zero', () => {
    const end = new Date(2026, 9, 12, 10, 0, 0)
    const pomo: PomoData = { workMin: 25, breakMin: 5, phase: 'work', endsAt: end.toISOString() }
    expect(pomodoroLeft(pomo, end.getTime() - 45000)).toBe(45000)
    expect(pomodoroLeft(pomo, end.getTime())).toBe(0)
    expect(pomodoroLeft(pomo, end.getTime() + 5000)).toBe(0)
  })
})

function intlOffset(zone: string, now: Date): number {
  return Math.round((zoneUtcDay(zone, now) - zoneUtcDay(undefined, now)) / DAY)
}

function zoneUtcDay(zone: string | undefined, now: Date): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(now)
  let y = 0
  let m = 0
  let d = 0
  for (const p of parts) {
    if (p.type === 'year') y = Number(p.value)
    else if (p.type === 'month') m = Number(p.value)
    else if (p.type === 'day') d = Number(p.value)
  }
  return Date.UTC(y, m - 1, d)
}
