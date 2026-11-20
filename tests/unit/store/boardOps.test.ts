import { describe, it, expect } from 'vitest'
import { produce } from 'immer'
import { createBoard, NodeRecord, Board } from '../../../src/shared/model'
import { removeNodes, setParent, absolutePos, sortForParents, addEdge, moveNodes } from '../../../src/renderer/store/boardOps'

const node = (id: string, x: number, y: number, extra: Partial<NodeRecord> = {}): NodeRecord => ({
  id, type: 'note', x, y, w: 100, h: 50, z: 0, data: {}, dataVersion: 1, ...extra
})

function board(): Board {
  const b = createBoard('t', null)
  b.nodes = [
    node('frame', 100, 100, { type: 'frame', w: 500, h: 400 }),
    node('child', 20, 30, { parentId: 'frame' }),
    node('a', 0, 0),
    node('b', 300, 0)
  ]
  b.edges = [
    { id: 'e1', from: 'a', to: 'child', style: { line: 'solid', arrow: 'end', curve: 'bezier', width: 2 } },
    { id: 'e2', from: 'a', to: 'b', style: { line: 'solid', arrow: 'end', curve: 'bezier', width: 2 } }
  ]
  b.frameOrder = ['frame']
  return b
}

describe('boardOps', () => {
  it('removing a node drops its edges', () => {
    const b = produce(board(), (d) => removeNodes(d, ['b']))
    expect(b.edges.map((e) => e.id)).toEqual(['e1'])
  })
  it('removing a frame keeps its child at the same absolute position', () => {
    const before = board()
    expect(absolutePos(before, 'child')).toEqual({ x: 120, y: 130 })
    const b = produce(before, (d) => removeNodes(d, ['frame']))
    const c = b.nodes.find((n) => n.id === 'child')!
    expect(c.parentId).toBeUndefined()
    expect({ x: c.x, y: c.y }).toEqual({ x: 120, y: 130 })
    expect(b.frameOrder).toEqual([])
  })
  it('setParent keeps the absolute position', () => {
    const b = produce(board(), (d) => setParent(d, 'b', 'frame'))
    const n = b.nodes.find((x) => x.id === 'b')!
    expect(n.parentId).toBe('frame')
    expect({ x: n.x, y: n.y }).toEqual({ x: 200, y: -100 })
    expect(absolutePos(b, 'b')).toEqual({ x: 300, y: 0 })
  })
  it('setParent refuses cycles', () => {
    const b = produce(board(), (d) => setParent(d, 'frame', 'child'))
    expect(b.nodes.find((x) => x.id === 'frame')!.parentId).toBeUndefined()
  })
  it('sortForParents puts parents first', () => {
    const b = board()
    const sorted = sortForParents([b.nodes[1], b.nodes[0], b.nodes[2]])
    expect(sorted.map((n) => n.id).indexOf('frame')).toBeLessThan(sorted.map((n) => n.id).indexOf('child'))
  })
  it('addEdge ignores self loops and duplicates', () => {
    const b = produce(board(), (d) => {
      addEdge(d, { id: 'x', from: 'a', to: 'a', style: d.edges[0].style })
      addEdge(d, { id: 'y', from: 'a', to: 'b', style: d.edges[0].style })
    })
    expect(b.edges).toHaveLength(2)
  })
  it('moveNodes skips locked nodes', () => {
    const start = board()
    start.nodes[2].locked = true
    const b = produce(start, (d) => moveNodes(d, [{ id: 'a', x: 50, y: 50 }, { id: 'b', x: 1, y: 2 }]))
    expect(b.nodes[2].x).toBe(0)
    expect(b.nodes[3].x).toBe(1)
  })
})
