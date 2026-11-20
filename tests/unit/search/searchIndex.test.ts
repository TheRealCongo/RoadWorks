import { describe, it, expect, beforeAll } from 'vitest'
import { createBoard } from '../../../src/shared/model'
import { registerNode } from '../../../src/renderer/nodes/registry'
import { SearchIndex } from '../../../src/renderer/features/search/searchIndex'

beforeAll(() => {
  registerNode({
    type: 'testnote', label: 'T', icon: (() => null) as never, category: 'text', description: '', defaultSize: { w: 1, h: 1 },
    dataVersion: 1, createData: () => ({}), Component: (() => null) as never, toText: (d: any) => d.text,
    tasks: (d: any) => d.tasks ?? []
  })
})

function board(title: string, text: string, tasks: any[] = []) {
  const b = createBoard(title, null)
  b.nodes.push({ id: 'n1', type: 'testnote', x: 0, y: 0, w: 1, h: 1, z: 0, data: { text, tasks }, dataVersion: 1 })
  return b
}

describe('SearchIndex', () => {
  it('finds nodes by prefix and fuzzy match', () => {
    const ix = new SearchIndex()
    ix.rebuild([board('Spawns', 'Vehicle spawn system design')])
    expect(ix.search('vehic').some((h) => h.kind === 'node')).toBe(true)
    expect(ix.search('vehicke').some((h) => h.kind === 'node')).toBe(true)
    expect(ix.search('spawns')[0].kind).toBe('board')
  })
  it('updateBoard replaces old text', () => {
    const ix = new SearchIndex()
    const b = board('B', 'alpha')
    ix.rebuild([b])
    b.nodes[0].data = { text: 'bravo' }
    ix.updateBoard(b)
    expect(ix.search('alpha')).toHaveLength(0)
    expect(ix.search('bravo')).toHaveLength(1)
  })
  it('task hits carry a taskId', () => {
    const ix = new SearchIndex()
    ix.rebuild([board('B', 'x', [{ id: 't1', text: 'Fix the loadout bug', done: false, priority: 0, tags: ['release'] }])])
    const hit = ix.search('loadout').find((h) => h.kind === 'task')!
    expect(hit.taskId).toBe('t1')
    expect(hit.nodeId).toBe('n1')
  })
})
