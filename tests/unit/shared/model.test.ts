import { describe, it, expect } from 'vitest'
import { createBoard, SCHEMA_VERSION } from '../../../src/shared/model'
import { migrateBoard, migrateWorkspace, BoardFormatError } from '../../../src/shared/migrations'
import { newId } from '../../../src/shared/ids'

describe('model', () => {
  it('createBoard has empty collections and default viewport', () => {
    const b = createBoard('Plan', null)
    expect(b.schemaVersion).toBe(SCHEMA_VERSION)
    expect(b.nodes).toEqual([])
    expect(b.edges).toEqual([])
    expect(b.strokes).toEqual([])
    expect(b.viewport).toEqual({ x: 0, y: 0, zoom: 1 })
    expect(b.id).toMatch(/^[0-9A-Za-z]{12}$/)
  })
  it('ids are unique and windows-safe', () => {
    const s = new Set(Array.from({ length: 1000 }, newId))
    expect(s.size).toBe(1000)
  })
})

describe('migrateBoard', () => {
  it('accepts a valid v1 board', () => {
    const b = createBoard('X', null)
    b.nodes.push({ id: 'n1', type: 'note', x: 1, y: 2, w: 3, h: 4, z: 0, data: { a: 1 }, dataVersion: 1 })
    expect(migrateBoard(JSON.parse(JSON.stringify(b)))).toEqual(b)
  })
  it('fills missing collections', () => {
    const b = migrateBoard({ id: 'abc', title: 'T' })
    expect(b.nodes).toEqual([])
    expect(b.edges).toEqual([])
  })
  it('rejects non-objects', () => {
    expect(() => migrateBoard('nope')).toThrow(BoardFormatError)
    expect(() => migrateBoard(null)).toThrow(BoardFormatError)
    expect(() => migrateBoard([])).toThrow(BoardFormatError)
  })
  it('rejects boards from a newer version', () => {
    expect(() => migrateBoard({ id: 'a', schemaVersion: 99 })).toThrow('newer')
  })
  it('defaults dataVersion and drops dangling edges and parents', () => {
    const b = migrateBoard({
      id: 'a',
      nodes: [{ id: 'n', type: 'note', parentId: 'gone', data: {} }],
      edges: [{ id: 'e', from: 'n', to: 'missing' }]
    })
    expect(b.nodes[0].dataVersion).toBe(1)
    expect(b.nodes[0].parentId).toBeUndefined()
    expect(b.edges).toEqual([])
  })
  it('migrateWorkspace requires a root board', () => {
    expect(() => migrateWorkspace({})).toThrow(BoardFormatError)
    expect(migrateWorkspace({ rootBoardId: 'r' }).archived).toEqual([])
  })
})
