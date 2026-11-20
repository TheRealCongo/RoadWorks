import type { TaskItem } from '@shared/tasks'

export interface KanbanColumn {
  id: string
  title: string
  doneColumn: boolean
  color?: string
  cards: TaskItem[]
}

export interface KanbanData {
  title: string
  columns: KanbanColumn[]
}

/** Every card across all columns, with `done` forced true for cards in a done column. */
export function allCards(data: KanbanData): TaskItem[] {
  const out: TaskItem[] = []
  for (const col of data.columns) {
    for (const card of col.cards) out.push({ ...card, done: col.doneColumn ? true : card.done })
  }
  return out
}

/** Moves a card into `toColumnId` at `toIndex`, syncing done/doneAt with the target column. */
export function moveCard(data: KanbanData, cardId: string, toColumnId: string, toIndex: number): void {
  const target = data.columns.find((c) => c.id === toColumnId)
  if (!target) return
  let card: TaskItem | undefined
  for (const col of data.columns) {
    const i = col.cards.findIndex((c) => c.id === cardId)
    if (i >= 0) {
      card = col.cards.splice(i, 1)[0]
      break
    }
  }
  if (!card) return
  if (target.doneColumn) {
    card.done = true
    card.doneAt = new Date().toISOString()
  } else {
    card.done = false
    delete card.doneAt
  }
  const idx = Math.max(0, Math.min(toIndex, target.cards.length))
  target.cards.splice(idx, 0, card)
}

/** Applies a task patch, moving the card between columns when its done state changes. */
export function setCardTask(data: KanbanData, id: string, patch: Partial<TaskItem>): void {
  const col = data.columns.find((c) => c.cards.some((k) => k.id === id))
  if (!col) return
  const i = col.cards.findIndex((k) => k.id === id)
  const card = col.cards[i]

  if (patch.done === true && !col.doneColumn) {
    col.cards.splice(i, 1)
    const target = data.columns.find((c) => c.doneColumn)
    card.done = true
    card.doneAt = new Date().toISOString()
    if (target) target.cards.push(card)
    else col.cards.splice(i, 0, card)
  } else if (patch.done === false && col.doneColumn) {
    col.cards.splice(i, 1)
    const target = data.columns.find((c) => !c.doneColumn)
    card.done = false
    delete card.doneAt
    if (target) target.cards.push(card)
    else col.cards.splice(i, 0, card)
  }

  applyFields(card, patch)
}

function applyFields(card: TaskItem, patch: Partial<TaskItem>): void {
  const rest: Partial<TaskItem> = { ...patch }
  delete rest.done
  delete rest.doneAt
  delete rest.id
  Object.assign(card, rest)
  const c = card as Partial<TaskItem>
  for (const k of Object.keys(rest) as (keyof TaskItem)[]) if (rest[k] === undefined) delete c[k]
}
