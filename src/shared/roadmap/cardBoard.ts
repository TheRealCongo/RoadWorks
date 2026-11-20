/**
 * A roadmap card linked to a board (e.g. one made from the Bug triage template) shows up on that board's
 * first kanban as a card of its own, in the column that matches the roadmap status. Pure: the renderer
 * applies the result with an ordinary board change, so it is one undo step like any other edit.
 */
import type { TaskItem } from '../tasks'
import type { Status } from './model'

export interface MirrorColumn {
  id: string
  title: string
  doneColumn: boolean
  cards: TaskItem[]
}

/** The kanban card that stands for roadmap card `itemId`. */
export const mirrorCardId = (itemId: string): string => `rm-${itemId}`

const find = (cols: MirrorColumn[], test: RegExp, done?: boolean): MirrorColumn | undefined =>
  cols.find((c) => test.test(c.title) && (done === undefined || c.doneColumn === done))

/**
 * Which column a roadmap status belongs in, by the columns' names first (Bug triage: New, Confirmed,
 * In progress, Fixed, Won't fix), then by position (any To do / Doing / Done board). Null leaves the card
 * where it is.
 */
export function columnForStatus(status: Status, cols: MirrorColumn[]): MirrorColumn | null {
  if (!cols.length) return null
  const open = cols.filter((c) => !c.doneColumn)
  const done = cols.filter((c) => c.doneColumn)
  const finished = done.find((c) => !/won'?t|wont|reject|drop|shelv|cancel/i.test(c.title)) ?? done[0] ?? cols[cols.length - 1]
  switch (status) {
    case 'plan':
    case 'idea':
      return open[0] ?? cols[0]
    case 'open':
      return find(cols, /confirm|triag|open|bug|todo|to do/i, false) ?? open[0] ?? cols[0]
    case 'test':
      return find(cols, /test|review|verif|qa/i) ?? open[open.length - 1] ?? finished
    case 'done':
      return finished
    case 'shelved':
      return find(cols, /won'?t|wont|reject|drop|shelv|cancel/i, true) ?? null
  }
}

/**
 * Puts the roadmap card on the kanban: creates it (first time), keeps its text in step with the title,
 * and moves it to the status column. Answers false when nothing had to change.
 */
export function mirrorIntoKanban(cols: MirrorColumn[], itemId: string, card: { title: string; status: Status }, now: string): boolean {
  const id = mirrorCardId(itemId)
  let from: MirrorColumn | undefined
  let at = -1
  for (const c of cols) {
    const i = c.cards.findIndex((k) => k.id === id)
    if (i >= 0) {
      from = c
      at = i
      break
    }
  }
  const target = columnForStatus(card.status, cols) ?? from ?? cols[0]
  if (!target) return false
  if (from && from === target && from.cards[at].text === card.title) return false
  const existing = from ? from.cards.splice(at, 1)[0] : null
  const task: TaskItem = existing ?? { id, text: card.title, done: false, priority: 0, tags: [] }
  task.text = card.title
  if (target.doneColumn) {
    if (!task.done) task.doneAt = now
    task.done = true
  } else {
    task.done = false
    delete task.doneAt
  }
  if (from === target) target.cards.splice(at, 0, task)
  else target.cards.push(task)
  return true
}
