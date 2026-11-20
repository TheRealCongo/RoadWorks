import { describe, it, expect } from 'vitest'
import { createBoard, NodeRecord } from '../../../src/shared/model'
import { toRFNodes, toRFEdges } from '../../../src/renderer/canvas/toRF'

const n = (id: string, extra: Partial<NodeRecord> = {}): NodeRecord => ({ id, type: 'note', x: 10, y: 20, w: 100, h: 50, z: 1, data: {}, dataVersion: 1, ...extra })

describe('toRFNodes', () => {
  it('orders parents first and keeps child positions relative', () => {
    const b = createBoard('t', null)
    b.nodes = [n('child', { parentId: 'f', x: 5, y: 6 }), n('f', { type: 'frame', w: 400, h: 300 })]
    const out = toRFNodes(b, [], null)
    expect(out.map((x) => x.id)).toEqual(['f', 'child'])
    expect(out[1].parentId).toBe('f')
    expect(out[1].position).toEqual({ x: 5, y: 6 })
    expect(out[0].zIndex).toBeLessThan(0)
  })
  it('reuses node objects when the record and flags are unchanged', () => {
    const b = createBoard('t', null)
    b.nodes = [n('a')]
    const one = toRFNodes(b, [], null)
    const two = toRFNodes(b, [], null)
    expect(two[0]).toBe(one[0])
    const three = toRFNodes(b, ['a'], null)
    expect(three[0]).not.toBe(one[0])
    expect(three[0].selected).toBe(true)
  })
  it('dims nodes outside the search matches', () => {
    const b = createBoard('t', null)
    b.nodes = [n('a'), n('b')]
    const out = toRFNodes(b, [], new Set(['a']))
    expect(out.find((x) => x.id === 'b')!.data.dim).toBe(true)
    expect(out.find((x) => x.id === 'a')!.data.dim).toBe(false)
  })
  it('locked nodes are not draggable', () => {
    const b = createBoard('t', null)
    b.nodes = [n('a', { locked: true })]
    expect(toRFNodes(b, [], null)[0].draggable).toBe(false)
  })
})

describe('toRFEdges', () => {
  it('maps arrows to markers', () => {
    const b = createBoard('t', null)
    b.edges = [
      { id: 'e1', from: 'a', to: 'b', style: { line: 'solid', arrow: 'both', curve: 'bezier', width: 2 } },
      { id: 'e2', from: 'a', to: 'b', style: { line: 'solid', arrow: 'none', curve: 'bezier', width: 2 } }
    ]
    const [e1, e2] = toRFEdges(b, new Set())
    expect(e1.markerEnd).toBeTruthy()
    expect(e1.markerStart).toBeTruthy()
    expect(e2.markerEnd).toBeUndefined()
  })
})
