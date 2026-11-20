import { describe, it, expect } from 'vitest'
import * as THREE from 'three'
import { unitGeometry, toObj, sceneBounds, readTransform, buildMesh, type GBObject } from '../../../src/renderer/nodes/greybox/scene'

const obj = (o: Partial<GBObject>): GBObject => ({ id: 'a', name: 'A', prim: 'box', pos: [0, 0, 0], rot: [0, 0, 0], size: [2, 3, 4], color: '#999999', ...o })

function bounds(g: THREE.BufferGeometry): THREE.Box3 {
  g.computeBoundingBox()
  return g.boundingBox!
}

describe('greybox geometry', () => {
  it('every primitive is unit sized with its base at y = 0', () => {
    for (const p of ['box', 'wedge', 'cylinder', 'stairs', 'plane', 'sphere'] as const) {
      const b = bounds(unitGeometry(p))
      expect(b.min.y, p).toBeCloseTo(0, 5)
      expect(b.max.y - b.min.y, p).toBeCloseTo(1, 5)
      expect(b.max.x - b.min.x, p).toBeCloseTo(1, 5)
      expect(b.max.z - b.min.z, p).toBeCloseTo(1, 5)
    }
  })
  it('stairs have the requested number of steps', () => {
    const g = unitGeometry('stairs', 5)
    // 5 boxes, 36 non-indexed vertices each
    expect(g.attributes.position.count).toBe(5 * 36)
  })
  it('meshes take their size from the object', () => {
    const m = buildMesh(obj({ pos: [1, 0, -2], rot: [0, 90, 0] }))
    const t = readTransform(m)
    expect(t.size).toEqual([2, 3, 4])
    expect(t.pos).toEqual([1, 0, -2])
    expect(t.rot[1]).toBeCloseTo(90)
  })
  it('scene bounds cover the objects', () => {
    const b = sceneBounds([obj({}), obj({ id: 'b', pos: [10, 0, 0], size: [2, 1, 2] })])
    expect(b.min.y).toBeCloseTo(0)
    expect(b.max.y).toBeCloseTo(3)
    expect(b.max.x).toBeCloseTo(11)
  })
  it('OBJ export has an object per block', async () => {
    const text = await toObj([obj({ name: 'Wall' }), obj({ id: 'b', name: 'Ramp', prim: 'wedge' })])
    expect((text.match(/^o /gm) ?? []).length).toBe(2)
    expect(text).toContain('o Wall')
  })
})
