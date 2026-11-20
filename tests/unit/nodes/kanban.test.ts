import { describe, it, expect } from 'vitest'
import type { TaskItem } from '../../../src/shared/tasks'
import { allCards, moveCard, setCardTask, type KanbanData } from '../../../src/renderer/nodes/kanban/logic'

const ISO = /^\d{4}-\d{2}-\d{2}T/

function card(id: string, over: Partial<TaskItem> = {}): TaskItem {
  return { id, text: '', done: false, priority: 0, tags: [], ...over }
}

function data(): KanbanData {
  return {
    title: 'Board',
    columns: [
      { id: 'todo', title: 'To do', doneColumn: false, cards: [card('a'), card('b')] },
      { id: 'doing', title: 'Doing', doneColumn: false, cards: [card('c')] },
      { id: 'done', title: 'Done', doneColumn: true, cards: [card('d', { done: true, doneAt: 'stamp' })] }
    ]
  }
}

describe('allCards', () => {
  it('collects every card across all columns in order', () => {
    expect(allCards(data()).map((c) => c.id)).toEqual(['a', 'b', 'c', 'd'])
  })
  it('forces done true for cards in a done column', () => {
    const d = data()
    d.columns[2].cards[0].done = false
    const out = allCards(d)
    expect(out.find((c) => c.id === 'd')!.done).toBe(true)
    expect(out.find((c) => c.id === 'a')!.done).toBe(false)
  })
  it('returns copies, not the stored objects', () => {
    const d = data()
    const out = allCards(d)
    expect(out[0]).not.toBe(d.columns[0].cards[0])
  })
})

describe('moveCard', () => {
  it('moves into a done column, setting done and doneAt', () => {
    const d = data()
    moveCard(d, 'a', 'done', 0)
    const done = d.columns.find((c) => c.id === 'done')!
    expect(done.cards.map((c) => c.id)).toEqual(['a', 'd'])
    expect(done.cards[0].done).toBe(true)
    expect(done.cards[0].doneAt).toMatch(ISO)
    expect(d.columns[0].cards.map((c) => c.id)).toEqual(['b'])
  })
  it('moves out of a done column, clearing done and doneAt', () => {
    const d = data()
    moveCard(d, 'd', 'todo', 0)
    const todo = d.columns[0]
    expect(todo.cards[0].id).toBe('d')
    expect(todo.cards[0].done).toBe(false)
    expect(todo.cards[0].doneAt).toBeUndefined()
    expect(d.columns[2].cards).toEqual([])
  })
  it('inserts at the requested index and clamps out-of-range indices', () => {
    const d = data()
    moveCard(d, 'c', 'todo', 1)
    expect(d.columns[0].cards.map((c) => c.id)).toEqual(['a', 'c', 'b'])
    moveCard(d, 'a', 'doing', 99)
    expect(d.columns[1].cards.map((c) => c.id)).toEqual(['a'])
    moveCard(d, 'a', 'doing', -5)
    expect(d.columns[1].cards.map((c) => c.id)).toEqual(['a'])
  })
  it('reorders within the same column by post-removal index', () => {
    const d = data()
    moveCard(d, 'a', 'todo', 2)
    expect(d.columns[0].cards.map((c) => c.id)).toEqual(['b', 'a'])
  })
  it('ignores an unknown card or unknown column', () => {
    const d = data()
    moveCard(d, 'nope', 'todo', 0)
    moveCard(d, 'a', 'nope', 0)
    expect(d.columns.map((c) => c.cards.length)).toEqual([2, 1, 1])
    expect(d.columns[0].cards.map((c) => c.id)).toEqual(['a', 'b'])
  })
})

describe('setCardTask', () => {
  it('moves to the first done column when done becomes true', () => {
    const d = data()
    setCardTask(d, 'a', { done: true })
    const done = d.columns.find((c) => c.id === 'done')!
    expect(done.cards.map((c) => c.id)).toEqual(['d', 'a'])
    expect(done.cards[1].done).toBe(true)
    expect(done.cards[1].doneAt).toMatch(ISO)
  })
  it('moves to the first non-done column when done becomes false', () => {
    const d = data()
    setCardTask(d, 'd', { done: false })
    const todo = d.columns[0]
    expect(todo.cards.map((c) => c.id)).toEqual(['a', 'b', 'd'])
    expect(todo.cards[2].done).toBe(false)
    expect(todo.cards[2].doneAt).toBeUndefined()
  })
  it('sets done in place when there is no done column', () => {
    const d = data()
    d.columns = d.columns.filter((c) => !c.doneColumn)
    setCardTask(d, 'a', { done: true })
    const a = d.columns[0].cards.find((c) => c.id === 'a')!
    expect(a.done).toBe(true)
    expect(a.doneAt).toMatch(ISO)
    expect(d.columns[0].cards.map((c) => c.id)).toEqual(['a', 'b'])
  })
  it('applies other fields and clears with an explicit undefined', () => {
    const d = data()
    setCardTask(d, 'a', { text: 'Hi', priority: 2, tags: ['x'], due: '2026-10-10' })
    const a = d.columns[0].cards[0]
    expect(a).toMatchObject({ text: 'Hi', priority: 2, tags: ['x'], due: '2026-10-10' })
    setCardTask(d, 'a', { due: undefined, tags: ['y'] })
    expect(a.due).toBeUndefined()
    expect(a.tags).toEqual(['y'])
  })
  it('leaves a card in place when its done state already matches its column', () => {
    const d = data()
    setCardTask(d, 'c', { done: false })
    expect(d.columns[1].cards.map((c) => c.id)).toEqual(['c'])
    setCardTask(d, 'd', { done: true })
    expect(d.columns[2].cards.map((c) => c.id)).toEqual(['d'])
  })
  it('ignores an unknown id', () => {
    const d = data()
    setCardTask(d, 'nope', { text: 'x' })
    expect(allCards(d).some((c) => c.text === 'x')).toBe(false)
  })
})
