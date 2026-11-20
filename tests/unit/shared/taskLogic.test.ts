import { describe, it, expect } from 'vitest'
import type { TaskItem, TaskRef } from '../../../src/shared/tasks'
import {
  parseDue,
  bucketOf,
  sortTasks,
  parseQuickAdd,
  formatDue,
  remindersFrom
} from '../../../src/shared/taskLogic'

const MON = new Date(2026, 9, 12, 10, 0) // Monday 12 Oct 2026, local

function task(over: Partial<TaskItem> = {}): TaskItem {
  return { id: 't', text: '', done: false, priority: 0, tags: [], ...over }
}

function ref(over: Partial<TaskRef> = {}): TaskRef {
  return {
    id: 't',
    text: '',
    done: false,
    priority: 0,
    tags: [],
    boardId: 'b1',
    nodeId: 'n1',
    boardTitle: 'Work',
    nodeTitle: 'Todo',
    ...over
  }
}

describe('parseDue', () => {
  it('parses YYYY-MM-DD as local midnight, all-day', () => {
    const r = parseDue('2026-10-20')
    expect(r).not.toBeNull()
    expect(r!.allDay).toBe(true)
    expect(r!.date.getTime()).toBe(new Date(2026, 9, 20).getTime())
    expect(r!.date.getHours()).toBe(0)
  })
  it('parses an ISO datetime as that instant', () => {
    const iso = new Date(2026, 9, 20, 15, 30).toISOString()
    const r = parseDue(iso)
    expect(r).not.toBeNull()
    expect(r!.allDay).toBe(false)
    expect(r!.date.getTime()).toBe(new Date(2026, 9, 20, 15, 30).getTime())
  })
  it('returns null for garbage', () => {
    expect(parseDue('not a date')).toBeNull()
    expect(parseDue('')).toBeNull()
    expect(parseDue('2026-13-40')).toBeNull()
  })
})

describe('bucketOf', () => {
  const now = new Date(2026, 9, 14, 10, 0) // Wednesday

  it('marks done tasks', () => {
    expect(bucketOf(task({ done: true }), now)).toBe('done')
    expect(bucketOf(task({ done: true, due: '2026-01-01' }), now)).toBe('done')
  })
  it('marks missing or invalid due as nodate', () => {
    expect(bucketOf(task(), now)).toBe('nodate')
    expect(bucketOf(task({ due: 'garbage' }), now)).toBe('nodate')
  })
  it('buckets all-day dates by local calendar day', () => {
    expect(bucketOf(task({ due: '2026-10-13' }), now)).toBe('overdue')
    expect(bucketOf(task({ due: '2026-10-14' }), now)).toBe('today')
    expect(bucketOf(task({ due: '2026-10-15' }), now)).toBe('week')
    expect(bucketOf(task({ due: '2026-10-21' }), now)).toBe('week')
    expect(bucketOf(task({ due: '2026-10-22' }), now)).toBe('later')
  })
  it('buckets datetimes by instant and local day', () => {
    expect(bucketOf(task({ due: new Date(2026, 9, 14, 8, 0).toISOString() }), now)).toBe('overdue')
    expect(bucketOf(task({ due: new Date(2026, 9, 14, 23, 0).toISOString() }), now)).toBe('today')
    expect(bucketOf(task({ due: new Date(2026, 9, 13, 23, 0).toISOString() }), now)).toBe('overdue')
    expect(bucketOf(task({ due: new Date(2026, 9, 15, 9, 0).toISOString() }), now)).toBe('week')
    expect(bucketOf(task({ due: new Date(2026, 9, 21, 9, 0).toISOString() }), now)).toBe('week')
    expect(bucketOf(task({ due: new Date(2026, 9, 22, 9, 0).toISOString() }), now)).toBe('later')
  })
  it('treats a datetime due exactly now as today', () => {
    expect(bucketOf(task({ due: now.toISOString() }), now)).toBe('today')
  })
})

describe('sortTasks', () => {
  it('sorts by due, then text', () => {
    const tasks = [
      task({ id: 'a', text: 'b', due: '2026-10-15' }),
      task({ id: 'b', text: 'a', due: '2026-10-15' }),
      task({ id: 'c', text: 'x', due: new Date(2026, 9, 14, 23, 0).toISOString() }),
      task({ id: 'd', text: 'y' }),
      task({ id: 'e', text: 'z', due: '2026-10-14', priority: 2 })
    ]
    expect(sortTasks(tasks).map((t) => t.id)).toEqual(['e', 'c', 'b', 'a', 'd'])
  })
  it('breaks due ties by priority descending', () => {
    const tasks = [
      task({ id: 'low', text: 'a', due: '2026-10-15', priority: 1 }),
      task({ id: 'high', text: 'z', due: '2026-10-15', priority: 3 }),
      task({ id: 'mid', text: 'b', due: '2026-10-15', priority: 2 })
    ]
    expect(sortTasks(tasks).map((t) => t.id)).toEqual(['high', 'mid', 'low'])
  })
  it('counts an all-day due as local midnight and returns a new array', () => {
    const allDay = task({ id: 'all', due: '2026-10-15' })
    const dateTime = task({ id: 'dt', due: new Date(2026, 9, 15, 1, 0).toISOString() })
    const input = [dateTime, allDay]
    const sorted = sortTasks(input)
    expect(sorted.map((t) => t.id)).toEqual(['all', 'dt'])
    expect(sorted).not.toBe(input)
    expect(input.map((t) => t.id)).toEqual(['dt', 'all'])
  })
})

describe('parseQuickAdd', () => {
  it('parses the vehicle spawn example', () => {
    const r = parseQuickAdd('Fix vehicle spawn !high #release fri 5pm', MON)
    expect(r).toEqual({
      text: 'Fix vehicle spawn',
      priority: 3,
      tags: ['release'],
      due: new Date(2026, 9, 16, 17, 0).toISOString()
    })
  })
  it('parses the buy milk example', () => {
    const r = parseQuickAdd('Buy milk tomorrow #home', MON)
    expect(r).toEqual({ text: 'Buy milk', priority: 0, tags: ['home'], due: '2026-10-13' })
  })
  it('reads the !!! priority token', () => {
    const r = parseQuickAdd('Ship it !!!', MON)
    expect(r.priority).toBe(3)
    expect(r.text).toBe('Ship it')
  })
  it('reads every priority token', () => {
    expect(parseQuickAdd('a !high', MON).priority).toBe(3)
    expect(parseQuickAdd('a !h', MON).priority).toBe(3)
    expect(parseQuickAdd('a !med', MON).priority).toBe(2)
    expect(parseQuickAdd('a !medium', MON).priority).toBe(2)
    expect(parseQuickAdd('a !m', MON).priority).toBe(2)
    expect(parseQuickAdd('a !!', MON).priority).toBe(2)
    expect(parseQuickAdd('a !low', MON).priority).toBe(1)
    expect(parseQuickAdd('a !l', MON).priority).toBe(1)
    expect(parseQuickAdd('a !', MON).priority).toBe(1)
    expect(parseQuickAdd('a plain', MON).priority).toBe(0)
  })
  it('does not read priority tokens glued onto a word', () => {
    const r = parseQuickAdd('nope!high', MON)
    expect(r.priority).toBe(0)
    expect(r.text).toBe('nope!high')
  })
  it('collects unique lowercased tags in order', () => {
    const r = parseQuickAdd('Ship #Alpha #beta-1 #alpha #x/y_z', MON)
    expect(r.tags).toEqual(['alpha', 'beta-1', 'x/y_z'])
    expect(r.text).toBe('Ship')
  })
  it('computes a relative reminder from a datetime due', () => {
    const r = parseQuickAdd('Standup tomorrow 9am remind 30m before', MON)
    expect(r.due).toBe(new Date(2026, 9, 13, 9, 0).toISOString())
    expect(r.remind).toBe(new Date(2026, 9, 13, 8, 30).toISOString())
    expect(r.text).toBe('Standup')
  })
  it('computes a relative reminder from an all-day due at 09:00', () => {
    const r = parseQuickAdd('Buy milk tomorrow remind 2h before', MON)
    expect(r.due).toBe('2026-10-13')
    expect(r.remind).toBe(new Date(2026, 9, 13, 7, 0).toISOString())
    expect(r.text).toBe('Buy milk')
  })
  it('ignores a relative reminder without a due date', () => {
    const r = parseQuickAdd('Call mum remind 30m before', MON)
    expect(r.remind).toBeUndefined()
    expect(r.due).toBeUndefined()
    expect(r.text).toBe('Call mum')
  })
  it('sets a reminder at a time on the due day', () => {
    const r = parseQuickAdd('Meeting tomorrow 2pm remind at 9am', MON)
    expect(r.due).toBe(new Date(2026, 9, 13, 14, 0).toISOString())
    expect(r.remind).toBe(new Date(2026, 9, 13, 9, 0).toISOString())
    expect(r.text).toBe('Meeting')
  })
  it('sets a reminder at a time later today when there is no due', () => {
    const r = parseQuickAdd('Plan remind at 4pm', MON)
    expect(r.due).toBeUndefined()
    expect(r.remind).toBe(new Date(2026, 9, 12, 16, 0).toISOString())
    expect(r.text).toBe('Plan')
  })
  it('rolls a passed time to tomorrow when there is no due', () => {
    const evening = new Date(2026, 9, 12, 17, 0)
    const r = parseQuickAdd('Plan remind at 4pm', evening)
    expect(r.remind).toBe(new Date(2026, 9, 13, 16, 0).toISOString())
  })
  it('accepts a 24h reminder time', () => {
    const r = parseQuickAdd('Plan remind at 16:30', MON)
    expect(r.remind).toBe(new Date(2026, 9, 12, 16, 30).toISOString())
  })
})

describe('formatDue', () => {
  const now = new Date(2026, 9, 12, 10, 0) // Monday 12 Oct 2026

  it('formats all-day dates', () => {
    expect(formatDue('2026-10-12', now)).toBe('Today')
    expect(formatDue('2026-10-13', now)).toBe('Tomorrow')
    expect(formatDue('2026-10-11', now)).toBe('Yesterday')
    expect(formatDue('2026-10-14', now)).toBe('Wed')
    expect(formatDue('2026-10-18', now)).toBe('Sun')
    expect(formatDue('2026-10-19', now)).toBe('Oct 19')
    expect(formatDue('2026-10-20', now)).toBe('Oct 20')
    expect(formatDue('2027-01-05', now)).toBe('Jan 5 2027')
  })
  it('formats datetimes with a 24h time', () => {
    expect(formatDue(new Date(2026, 9, 12, 17, 0).toISOString(), now)).toBe('Today 17:00')
    expect(formatDue(new Date(2026, 9, 16, 9, 30).toISOString(), now)).toBe('Fri 09:30')
    expect(formatDue(new Date(2026, 9, 20, 8, 0).toISOString(), now)).toBe('Oct 20 08:00')
    expect(formatDue(new Date(2026, 9, 11, 18, 0).toISOString(), now)).toBe('Yesterday 18:00')
    expect(formatDue(new Date(2027, 0, 5, 8, 0).toISOString(), now)).toBe('Jan 5 2027 08:00')
  })
  it('returns an empty label for an invalid due', () => {
    expect(formatDue('garbage', now)).toBe('')
  })
})

describe('remindersFrom', () => {
  const now = new Date(2026, 9, 12, 10, 0)

  it('selects reminders inside the horizon and sorts by at', () => {
    const tasks = [
      ref({ id: 'later', remind: new Date(2026, 9, 12, 12, 0).toISOString() }),
      ref({
        id: 'earlier',
        text: 'B',
        due: '2026-10-12',
        remind: new Date(2026, 9, 12, 11, 0).toISOString()
      })
    ]
    const out = remindersFrom(tasks, now, 24 * 60 * 60 * 1000)
    expect(out.map((r) => r.taskId)).toEqual(['earlier', 'later'])
    expect(out[0]).toEqual({
      taskId: 'earlier',
      boardId: 'b1',
      nodeId: 'n1',
      title: 'B',
      body: 'Work - due Today',
      at: new Date(2026, 9, 12, 11, 0).toISOString()
    })
  })
  it('drops done, past, out-of-horizon and invalid reminders', () => {
    const tasks = [
      ref({ id: 'done', done: true, remind: new Date(2026, 9, 12, 11, 0).toISOString() }),
      ref({ id: 'past', remind: new Date(2026, 9, 12, 9, 0).toISOString() }),
      ref({ id: 'now', remind: now.toISOString() }),
      ref({ id: 'far', remind: new Date(2026, 9, 13, 11, 0).toISOString() }),
      ref({ id: 'bad', remind: 'nope' }),
      ref({ id: 'ok', remind: new Date(2026, 9, 12, 10, 30).toISOString() })
    ]
    const out = remindersFrom(tasks, now, 24 * 60 * 60 * 1000)
    expect(out.map((r) => r.taskId)).toEqual(['ok'])
  })
  it('includes a reminder exactly on the horizon edge', () => {
    const tasks = [ref({ id: 'edge', remind: new Date(2026, 9, 12, 11, 0).toISOString() })]
    expect(remindersFrom(tasks, now, 60 * 60 * 1000).map((r) => r.taskId)).toEqual(['edge'])
  })
  it('defaults the title and omits the due suffix', () => {
    const tasks = [ref({ id: 'x', text: '', remind: new Date(2026, 9, 12, 11, 0).toISOString() })]
    const out = remindersFrom(tasks, now, 60 * 60 * 1000)
    expect(out[0].title).toBe('Task')
    expect(out[0].body).toBe('Work')
  })
})
