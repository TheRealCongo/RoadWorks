import { parseDue } from '@shared/taskLogic'

export type CalendarView = 'month' | 'week' | 'agenda'

export interface CalEvent {
  id: string
  title: string
  start: string
  end: string
  allDay: boolean
  color?: string
  notes?: string
}

const DAY_MS = 24 * 60 * 60 * 1000
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/

/** Local Date -> 'YYYY-MM-DD'. */
export function toYmd(d: Date): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

/** 'YYYY-MM-DD' -> local midnight, or null when invalid. */
export function fromYmd(ymd: string): Date | null {
  if (typeof ymd !== 'string') return null
  const m = ISO_DATE.exec(ymd)
  if (!m) return null
  const y = Number(m[1])
  const mo = Number(m[2])
  const d = Number(m[3])
  const date = new Date(y, mo - 1, d)
  if (date.getFullYear() !== y || date.getMonth() !== mo - 1 || date.getDate() !== d) return null
  return date
}

export function addDays(d: Date, n: number): Date {
  const out = new Date(d.getFullYear(), d.getMonth(), d.getDate())
  out.setDate(out.getDate() + n)
  return out
}

/** Monday on or before d. */
export function mondayOf(d: Date): Date {
  const out = new Date(d.getFullYear(), d.getMonth(), d.getDate())
  const dow = (out.getDay() + 6) % 7 // 0 = Monday
  out.setDate(out.getDate() - dow)
  return out
}

/** 42 'YYYY-MM-DD' cells covering the cursor's month, Monday first. */
export function monthGrid(cursor: string): string[] {
  const d = fromYmd(cursor) ?? new Date()
  const first = new Date(d.getFullYear(), d.getMonth(), 1)
  const start = mondayOf(first)
  const out: string[] = []
  for (let i = 0; i < 42; i++) out.push(toYmd(addDays(start, i)))
  return out
}

/** 7 'YYYY-MM-DD' cells for the cursor's week, Monday first. */
export function weekDays(cursor: string): string[] {
  const d = fromYmd(cursor) ?? new Date()
  const start = mondayOf(d)
  const out: string[] = []
  for (let i = 0; i < 7; i++) out.push(toYmd(addDays(start, i)))
  return out
}

/** Local calendar date of an ISO instant, or '' when unparseable. */
export function localDayOfInstant(iso: string): string {
  const t = Date.parse(iso)
  return Number.isNaN(t) ? '' : toYmd(new Date(t))
}

/** Events overlapping `day` (all-day by date range, timed by local dates). */
export function eventsOnDay(events: readonly CalEvent[], day: string): CalEvent[] {
  return events.filter((ev) => {
    if (ev.allDay) {
      const e = ev.end || ev.start
      return day >= ev.start && day <= e
    }
    const s = localDayOfInstant(ev.start)
    const e = localDayOfInstant(ev.end || ev.start)
    return s !== '' && e !== '' && day >= s && day <= e
  })
}

/** Tasks whose due (all-day or datetime) falls on `day` by local date. */
export function tasksOnDay<T extends { due?: string }>(tasks: readonly T[], day: string): T[] {
  return tasks.filter((t) => {
    if (!t.due) return false
    const info = parseDue(t.due)
    return info ? toYmd(info.date) === day : false
  })
}

/** Move an event onto `toDay`, preserving its all-day span or timed duration. */
export function moveEvent(ev: CalEvent, toDay: string): CalEvent {
  if (ev.allDay) {
    const s = fromYmd(ev.start)
    const e = fromYmd(ev.end || ev.start)
    if (!s || !e) return { ...ev, start: toDay, end: toDay }
    const span = Math.max(0, Math.round((e.getTime() - s.getTime()) / DAY_MS))
    return { ...ev, start: toDay, end: toYmd(addDays(fromYmd(toDay)!, span)) }
  }
  const s = Date.parse(ev.start)
  const e = Date.parse(ev.end || ev.start)
  const target = fromYmd(toDay)
  if (Number.isNaN(s) || Number.isNaN(e) || !target) return { ...ev, start: toDay, end: toDay }
  const dur = Math.max(0, e - s)
  const startDate = new Date(s)
  const newStart = new Date(
    target.getFullYear(),
    target.getMonth(),
    target.getDate(),
    startDate.getHours(),
    startDate.getMinutes(),
    startDate.getSeconds(),
    startDate.getMilliseconds()
  )
  const newEnd = new Date(newStart.getTime() + dur)
  return { ...ev, start: newStart.toISOString(), end: newEnd.toISOString() }
}

/** Shift the cursor one period forward (dir=1) or back (dir=-1). */
export function shiftCursor(cursor: string, view: CalendarView, dir: number): string {
  const d = fromYmd(cursor) ?? new Date()
  if (view === 'week') return toYmd(addDays(d, 7 * dir))
  if (view === 'agenda') return toYmd(addDays(d, 30 * dir))
  const target = new Date(d.getFullYear(), d.getMonth() + dir, 1)
  const last = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate()
  target.setDate(Math.min(d.getDate(), last))
  return toYmd(target)
}
