export type ClockMode = 'clock' | 'stopwatch' | 'countdown' | 'pomodoro'

export interface StopwatchData {
  startedAt?: string
  accumulatedMs: number
  laps: number[]
}

export interface PomoData {
  workMin: number
  breakMin: number
  phase: 'work' | 'break'
  endsAt?: string
  pausedLeftMs?: number
}

const MIN_MS = 60 * 1000
const HOUR_MS = 60 * MIN_MS
const DAY_MS = 24 * HOUR_MS

const pad = (n: number): string => String(n).padStart(2, '0')

/** 'H:MM:SS' under a day, otherwise 'D d HH:MM:SS'. */
export function formatDuration(ms: number): string {
  const total = Math.max(0, Math.floor(ms))
  if (total < DAY_MS) {
    const h = Math.floor(total / HOUR_MS)
    const m = Math.floor(total / MIN_MS) % 60
    const s = Math.floor(total / 1000) % 60
    return `${h}:${pad(m)}:${pad(s)}`
  }
  const d = Math.floor(total / DAY_MS)
  const h = Math.floor(total / HOUR_MS) % 24
  const m = Math.floor(total / MIN_MS) % 60
  const s = Math.floor(total / 1000) % 60
  return `${d} d ${pad(h)}:${pad(m)}:${pad(s)}`
}

/** Display label for a zone: 'Zulu', 'Local', or the city name. */
export function zoneLabel(zone: string): string {
  if (zone === 'UTC') return 'Zulu'
  if (zone === 'local') return 'Local'
  const slash = zone.lastIndexOf('/')
  return slash === -1 ? zone : zone.slice(slash + 1).replace(/_/g, ' ')
}

function localYmd(d: Date): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

function zoneYmd(zone: string, d: Date): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(d)
  let y = ''
  let m = ''
  let day = ''
  for (const p of parts) {
    if (p.type === 'year') y = p.value
    else if (p.type === 'month') m = p.value
    else if (p.type === 'day') day = p.value
  }
  return `${y}-${m}-${day}`
}

function parseYmd(ymd: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd)
  if (!m) return null
  const y = Number(m[1])
  const mo = Number(m[2])
  const d = Number(m[3])
  const date = new Date(y, mo - 1, d)
  if (date.getFullYear() !== y || date.getMonth() !== mo - 1 || date.getDate() !== d) return null
  return date
}

/** Calendar-day offset of `zone` relative to the system's local date at `now`. */
export function dayOffset(zone: string, now: Date): number {
  const local = parseYmd(localYmd(now))
  const zoned = parseYmd(zone === 'local' ? localYmd(now) : zoneYmd(zone, now))
  if (!local || !zoned) return 0
  return Math.round((zoned.getTime() - local.getTime()) / DAY_MS)
}

/** Stopwatch elapsed ms: accumulated plus the running delta. */
export function stopwatchElapsed(sw: StopwatchData, nowMs: number): number {
  if (sw.startedAt) {
    const start = Date.parse(sw.startedAt)
    if (!Number.isNaN(start)) return sw.accumulatedMs + Math.max(0, nowMs - start)
  }
  return sw.accumulatedMs
}

/** Pomodoro ms remaining, clamped at zero; full phase length before the first start. */
export function pomodoroLeft(pomo: PomoData, nowMs: number): number {
  if (pomo.endsAt) {
    const end = Date.parse(pomo.endsAt)
    if (!Number.isNaN(end)) return Math.max(0, end - nowMs)
  }
  if (pomo.pausedLeftMs != null) return Math.max(0, pomo.pausedLeftMs)
  return (pomo.phase === 'work' ? pomo.workMin : pomo.breakMin) * MIN_MS
}
