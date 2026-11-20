import { describe, it, expect } from 'vitest'
import { migrateBoard, migrateWorkspace } from '../../../src/shared/migrations'
import { SCHEMA_VERSION } from '../../../src/shared/model'

const v1 = {
  id: 'b1',
  schemaVersion: 1,
  title: 'Old',
  parentBoardId: null,
  nodes: [{ id: 'n1', type: 'note', x: 0, y: 0, w: 100, h: 80, z: 0, data: {}, dataVersion: 1 }],
  edges: [],
  strokes: [{ id: 's1', kind: 'rect', points: [[0, 0, 0.5], [10, 10, 0.5]], color: '#fff', size: 2, opacity: 1 }],
  viewport: { x: 0, y: 0, zoom: 1 }
}

describe('schema v2 migration', () => {
  it('upgrades a v1 board with an empty thread list', () => {
    const b = migrateBoard(v1)
    expect(b.schemaVersion).toBe(SCHEMA_VERSION)
    expect(SCHEMA_VERSION).toBe(2)
    expect(b.threads).toEqual([])
    expect(b.strokes[0].kind).toBe('rect')
  })

  it('keeps v2 stroke styling and drops bad values', () => {
    const b = migrateBoard({
      ...v1,
      schemaVersion: 2,
      strokes: [
        { id: 's2', kind: 'star', points: [[0, 0], [5, 5]], color: '#f00', size: 3, opacity: 1, fill: '#0f0', dash: 'dashed', arrowStart: true, rotation: 0.5, behind: true },
        { id: 's3', kind: 'text', points: [[1, 2]], color: '#000', size: 1, opacity: 1, text: 'Hi', fontSize: 18, dash: 'wavy', rotation: 'x' },
        { id: 's4', kind: 'stamp', points: [[0, 0], [32, 32]], color: '#000', size: 1, opacity: 1, stamp: { kind: 'icon', set: 'tabler', name: 'flag' } },
        { id: 's5', kind: 'mystery', points: [[0, 0]], color: '#000', size: 1, opacity: 1 }
      ]
    })
    const [star, text, stamp, unknown] = b.strokes
    expect(star).toMatchObject({ kind: 'star', fill: '#0f0', dash: 'dashed', arrowStart: true, rotation: 0.5, behind: true })
    expect(text).toMatchObject({ kind: 'text', text: 'Hi', fontSize: 18 })
    expect(text.dash).toBeUndefined()
    expect(text.rotation).toBeUndefined()
    expect(stamp.stamp).toEqual({ kind: 'icon', set: 'tabler', name: 'flag' })
    expect(unknown.kind).toBe('pen')
  })

  it('keeps threads, drops anchors to missing nodes and comments without authors', () => {
    const b = migrateBoard({
      ...v1,
      schemaVersion: 2,
      threads: [
        {
          id: 't1',
          anchor: { nodeId: 'n1', x: 4, y: 6 },
          resolved: false,
          createdAt: '2026-10-14T00:00:00.000Z',
          comments: [
            { id: 'c1', author: { id: 'u1', name: 'Sam', color: '#f2c14e', kind: 'person' }, text: 'Look @claude', mentions: ['claude'], createdAt: '2026-10-14T00:00:00.000Z' },
            { id: 'c2', text: 'no author' }
          ]
        },
        { id: 't2', anchor: { nodeId: 'gone', x: 100, y: 200 }, resolved: true, resolvedBy: { id: 'u1', name: 'Sam' }, comments: [] },
        { nope: true }
      ]
    })
    expect(b.threads).toHaveLength(2)
    expect(b.threads[0].anchor).toEqual({ nodeId: 'n1', x: 4, y: 6 })
    expect(b.threads[0].comments).toHaveLength(1)
    expect(b.threads[0].comments[0].mentions).toEqual(['claude'])
    expect(b.threads[1].anchor).toEqual({ x: 100, y: 200 })
    expect(b.threads[1].resolvedBy).toMatchObject({ id: 'u1', kind: 'person' })
  })

  it('leaves out the old live-sharing fields of workspace.json', () => {
    const m = migrateWorkspace({
      schemaVersion: 2,
      name: 'W',
      rootBoardId: 'b1',
      spaces: [{ id: 'sp1', kind: 'folder', name: 'Drive', folderPath: 'G:\\My Drive\\Shared' }],
      shared: { b1: { spaceId: 'sp1' }, b2: { spaceId: 'team', remoteId: 'ws.b2', owner: 'Someone' } }
    })
    expect(m.name).toBe('W')
    expect(m.rootBoardId).toBe('b1')
    expect('spaces' in m).toBe(false)
    expect('shared' in m).toBe(false)
  })
})
