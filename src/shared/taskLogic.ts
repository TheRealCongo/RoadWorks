import * as chrono from 'chrono-node'
import { differenceInCalendarDays, format, startOfDay } from 'date-fns'
import type { ReminderItem } from './api'
import type { TaskItem, TaskRef } from './tasks'

export type TaskBucket = 'overdue' | 'today' | 'week' | 'later' | 'nodate' | 'done'

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/

const PRIORITY_RE = /(^|\s)(!high|!medium|!med|!low|!h|!m|!l|!!!|!!|!)(?=\s|$)/gi
const TAG_RE = /(^|\s)#([A-Za-z0-9_/-]+)/g
const REMIND_BEFORE_RE =
  /(^|\s)remind\s+(\d+)\s*(minutes|minute|mins|min|days|day|hours|hour|hrs|hr|m|h|d)\s+before(?=\s|$)/i
const REMIND_AT_RE = /(^|\s)remind\s+at\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)?(?=\s|$)/i

interface QuickAddResult {
  text: string
  due?: string
  priority: 0 | 1 | 2 | 3
  tags: string[]
  remind?: string
}

type ReminderSpec = { kind: 'before'; amountMs: number } | { kind: 'at'; hours: number; minutes: number }

/** Parse 'YYYY-MM-DD' as local midnight, any other Date-parseable string as an instant. */
export function parseDue(due: string): { date: Date; allDay: boolean } | null {
  if (typeof due !== 'string' || due.length === 0) return null
  const match = ISO_DATE.exec(due)
  if (match) {
    const year = Number(match[1])
    const month = Number(match[2])
    const day = Number(match[3])
    const date = new Date(year, month - 1, day)
    if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return null
    return { date, allDay: true }
  }
  const time = Date.parse(due)
  if (Number.isNaN(time)) return null
  return { date: new Date(time), allDay: false }
}

/** Which list a task belongs in, relative to `now`. */
export function bucketOf(t: TaskItem, now: Date): TaskBucket {
  if (t.done) return 'done'
  const info = t.due ? parseDue(t.due) : null
  if (!info) return 'nodate'
  if (info.allDay) {
    const diff = differenceInCalendarDays(startOfDay(info.date), startOfDay(now))
    if (diff < 0) return 'overdue'
    if (diff === 0) return 'today'
    if (diff <= 7) return 'week'
    return 'later'
  }
  if (info.date.getTime() < now.getTime()) return 'overdue'
  const diff = differenceInCalendarDays(startOfDay(info.date), startOfDay(now))
  if (diff === 0) return 'today'
  if (diff >= 1 && diff <= 7) return 'week'
  return 'later'
}

/** A new array sorted by due (no due last), then priority descending, then text. */
export function sortTasks<T extends TaskItem>(ts: T[]): T[] {
  return [...ts].sort((a, b) => {
    const da = dueSortKey(a.due)
    const db = dueSortKey(b.due)
    if (da !== db) return da - db
    if (a.priority !== b.priority) return b.priority - a.priority
    return a.text.localeCompare(b.text)
  })
}

/** Parse the quick-add grammar into a title + metadata. */
export function parseQuickAdd(input: string, now: Date): QuickAddResult {
  let text = input
  let priority: 0 | 1 | 2 | 3 = 0

  text = text.replace(PRIORITY_RE, (_full: string, _space: string, token: string) => {
    const p = priorityOf(token)
    if (p > priority) priority = p
    return ' '
  })

  const tags: string[] = []
  text = text.replace(TAG_RE, (_full: string, _space: string, tag: string) => {
    const t = tag.toLowerCase()
    if (!tags.includes(t)) tags.push(t)
    return ' '
  })

  let spec: ReminderSpec | null = null
  const before = REMIND_BEFORE_RE.exec(text)
  if (before) {
    spec = { kind: 'before', amountMs: Number(before[2]) * unitMs(before[3]) }
    text = text.slice(0, before.index) + ' ' + text.slice(before.index + before[0].length)
  } else {
    const at = REMIND_AT_RE.exec(text)
    if (at) {
      const hours = Number(at[2])
      const minutes = at[3] ? Number(at[3]) : 0
      const ampm = at[4] ? at[4].toLowerCase() : ''
      const h24 = ampm ? (ampm === 'pm' ? (hours === 12 ? 12 : hours + 12) : hours === 12 ? 0 : hours) : hours
      if (h24 >= 0 && h24 <= 23 && minutes >= 0 && minutes <= 59) {
        spec = { kind: 'at', hours: h24, minutes }
        text = text.slice(0, at.index) + ' ' + text.slice(at.index + at[0].length)
      }
    }
  }

  let due: string | undefined
  const results = chrono.parse(text, now, { forwardDate: true })
  if (results.length > 0) {
    const result = results[0]
    const date = result.start.date()
    due = result.start.isCertain('hour') ? date.toISOString() : toLocalYmd(date)
    text = text.slice(0, result.index) + ' ' + text.slice(result.index + result.text.length)
  }

  let remind: string | undefined
  if (spec) {
    const info = due ? parseDue(due) : null
    if (spec.kind === 'before') {
      if (info) {
        const base = info.allDay
          ? new Date(info.date.getFullYear(), info.date.getMonth(), info.date.getDate(), 9, 0, 0, 0)
          : info.date
        remind = new Date(base.getTime() - spec.amountMs).toISOString()
      }
    } else {
      const baseDay = info ? info.date : now
      const candidate = new Date(
        baseDay.getFullYear(),
        baseDay.getMonth(),
        baseDay.getDate(),
        spec.hours,
        spec.minutes,
        0,
        0
      )
      if (!info && candidate.getTime() <= now.getTime()) candidate.setDate(candidate.getDate() + 1)
      remind = candidate.toISOString()
    }
  }

  const out: QuickAddResult = {
    text: text.replace(/\s+/g, ' ').trim(),
    priority,
    tags
  }
  if (due) out.due = due
  if (remind) out.remind = remind
  return out
}

/** Human label for a due value, e.g. 'Today 17:00', 'Fri 09:30', 'Oct 20'. */
export function formatDue(due: string, now: Date): string {
  const info = parseDue(due)
  if (!info) return ''
  const date = info.date
  const diff = differenceInCalendarDays(startOfDay(date), startOfDay(now))
  let label: string
  if (diff === 0) label = 'Today'
  else if (diff === 1) label = 'Tomorrow'
  else if (diff === -1) label = 'Yesterday'
  else if (diff >= 2 && diff <= 6) label = format(date, 'EEE')
  else {
    label = format(date, 'MMM d')
    if (date.getFullYear() !== now.getFullYear()) label += ' ' + date.getFullYear()
  }
  if (info.allDay) return label
  return label + ' ' + format(date, 'HH:mm')
}

/** Reminder items for tasks whose remind time lands in (now, now + horizonMs]. */
export function remindersFrom(tasks: TaskRef[], now: Date, horizonMs: number): ReminderItem[] {
  const start = now.getTime()
  const end = start + horizonMs
  const out: ReminderItem[] = []
  for (const task of tasks) {
    if (task.done || !task.remind) continue
    const at = Date.parse(task.remind)
    if (Number.isNaN(at) || at <= start || at > end) continue
    out.push({
      taskId: task.id,
      boardId: task.boardId,
      nodeId: task.nodeId,
      title: task.text || 'Task',
      body: task.boardTitle + (task.due ? ' - due ' + formatDue(task.due, now) : ''),
      at: new Date(at).toISOString()
    })
  }
  out.sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
  return out
}

function dueSortKey(due?: string): number {
  if (!due) return Number.POSITIVE_INFINITY
  const info = parseDue(due)
  return info ? info.date.getTime() : Number.POSITIVE_INFINITY
}

function priorityOf(token: string): 0 | 1 | 2 | 3 {
  const t = token.toLowerCase()
  if (t === '!high' || t === '!h' || t === '!!!') return 3
  if (t === '!med' || t === '!medium' || t === '!m' || t === '!!') return 2
  if (t === '!low' || t === '!l' || t === '!') return 1
  return 0
}

function unitMs(unit: string): number {
  const u = unit.toLowerCase()
  if (u.startsWith('d')) return 24 * 60 * 60 * 1000
  if (u.startsWith('h')) return 60 * 60 * 1000
  return 60 * 1000
}

function toLocalYmd(date: Date): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}
