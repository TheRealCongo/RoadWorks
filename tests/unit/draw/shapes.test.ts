import { describe, it, expect } from 'vitest'
import type { Stroke } from '../../../src/shared/model'
import {
  eraseSegment, hitStrokeV2, nodesInLasso, rotateStroke, scaleStroke, shapeGeometry, strokeBounds, strokePivot, strokesInLasso, translateStroke
} from '../../../src/renderer/features/draw/shapes'

const S = (kind: Stroke['kind'], pts: [number, number][], extra: Partial<Stroke> = {}): Stroke => ({
  id: kind + pts.length, kind, points: pts.map(([x, y]) => [x, y, 0.5]), color: '#fff', size: 2, opacity: 1, ...extra
})
const box = (kind: Stroke['kind'], extra: Partial<Stroke> = {}) => S(kind, [[0, 0], [100, 50]], extra)

describe('shape geometry', () => {
  it('closes every boxed shape and polygon, leaves lines open', () => {
    for (const k of ['rect', 'ellipse', 'diamond', 'triangle', 'star', 'hexagon', 'callout'] as const) {
      const g = shapeGeometry(box(k))
      expect(g.closed).toBe(true)
      expect(g.d.length).toBeGreaterThan(10)
    }
    expect(shapeGeometry(S('polygon', [[0, 0], [10, 0], [5, 8]])).d.endsWith('Z')).toBe(true)
    expect(shapeGeometry(box('line')).closed).toBe(false)
  })

  it('draws a star with 10 vertices and a hexagon with 6', () => {
    expect((shapeGeometry(box('star')).d.match(/[ML]/g) ?? []).length).toBe(10)
    expect((shapeGeometry(box('hexagon')).d.match(/[ML]/g) ?? []).length).toBe(6)
    expect((shapeGeometry(box('diamond')).d.match(/[ML]/g) ?? []).length).toBe(4)
  })

  it('gives arrows one head, or two with arrowStart', () => {
    expect(shapeGeometry(box('arrow')).arrowHeads).toHaveLength(1)
    expect(shapeGeometry(box('arrow', { arrowStart: true })).arrowHeads).toHaveLength(2)
    expect(shapeGeometry(box('line')).arrowHeads).toHaveLength(0)
  })

  it('rounds rectangle corners for thick strokes only', () => {
    expect(shapeGeometry(box('rect', { size: 2 })).d).not.toContain('a')
    expect(shapeGeometry(box('rect', { size: 8 })).d).toContain('a')
  })

  it('puts the callout tail at its last point', () => {
    const c = S('callout', [[0, 0], [100, 50], [20, 120]])
    expect(shapeGeometry(c).d).toContain('L20 120')
  })
})

describe('bounds and pivots', () => {
  it('normalises boxes drawn in any direction', () => {
    expect(strokeBounds(S('rect', [[100, 50], [0, 0]]))).toEqual({ x: 0, y: 0, w: 100, h: 50 })
  })

  it('accounts for rotation', () => {
    const b = strokeBounds(box('rect', { rotation: Math.PI / 2 }))
    expect(Math.round(b.w)).toBe(50)
    expect(Math.round(b.h)).toBe(100)
    expect(Math.round(b.x)).toBe(25)
  })

  it('uses the points for freehand and polygons', () => {
    expect(strokeBounds(S('pen', [[5, 5], [20, 1], [8, 30]]))).toEqual({ x: 5, y: 1, w: 15, h: 29 })
  })

  it('sizes text from its font size and length', () => {
    const t = S('text', [[10, 10]], { text: 'Hello', fontSize: 20 })
    const b = strokeBounds(t)
    expect(b.x).toBe(10)
    expect(b.h).toBeCloseTo(28)
    expect(b.w).toBeGreaterThan(40)
    expect(strokePivot(t)).toEqual({ x: 10, y: 10 })
  })
})

describe('hit testing', () => {
  it('hits outlines within tolerance and misses empty interiors', () => {
    const r = box('rect')
    expect(hitStrokeV2(r, 0, 25, 2)).toBe(true)
    expect(hitStrokeV2(r, 50, 25, 2)).toBe(false)
  })

  it('hits filled interiors', () => {
    expect(hitStrokeV2(box('rect', { fill: '#f00' }), 50, 25, 2)).toBe(true)
    expect(hitStrokeV2(box('ellipse', { fill: '#f00' }), 50, 25, 2)).toBe(true)
    expect(hitStrokeV2(box('ellipse', { fill: '#f00' }), 2, 2, 0)).toBe(false)
    expect(hitStrokeV2(box('triangle', { fill: '#f00' }), 50, 40, 0)).toBe(true)
  })

  it('tests rotated shapes in their own frame', () => {
    const r = box('rect', { fill: '#f00', rotation: Math.PI / 2 })
    // Rotated 90 degrees about (50, 25): it now spans x 25..75, y -25..75.
    expect(hitStrokeV2(r, 50, -10, 0)).toBe(true)
    expect(hitStrokeV2(r, 5, 25, 0)).toBe(false)
  })

  it('hits lines and text boxes', () => {
    expect(hitStrokeV2(S('line', [[0, 0], [100, 0]]), 50, 2, 2)).toBe(true)
    expect(hitStrokeV2(S('text', [[0, 0]], { text: 'Hi there', fontSize: 20 }), 10, 10, 0)).toBe(true)
  })
})

describe('transforms', () => {
  it('translates every point', () => {
    const t = translateStroke(S('pen', [[0, 0], [1, 1]]), 10, -5)
    expect(t.points.map((p) => [p[0], p[1]])).toEqual([[10, -5], [11, -4]])
  })

  it('scales into a target box and thickens freehand', () => {
    const s = scaleStroke(S('pen', [[0, 0], [10, 10]], { size: 4 }), { x: 0, y: 0, w: 10, h: 10 }, { x: 100, y: 100, w: 20, h: 20 })
    expect(s.points.map((p) => [p[0], p[1]])).toEqual([[100, 100], [120, 120]])
    expect(s.size).toBeCloseTo(8)
  })

  it('scales text font size', () => {
    const s = scaleStroke(S('text', [[0, 0]], { text: 'x', fontSize: 20 }), { x: 0, y: 0, w: 10, h: 10 }, { x: 0, y: 0, w: 20, h: 20 })
    expect(s.fontSize).toBeCloseTo(40)
  })

  it('rotates boxed shapes by storing rotation and moving their centre', () => {
    const r = rotateStroke(box('rect'), Math.PI, 0, 0)
    expect(r.rotation).toBeCloseTo(Math.PI)
    const b = strokeBounds({ ...r, rotation: 0 })
    expect(Math.round(b.x + b.w / 2)).toBe(-50)
    expect(Math.round(b.y + b.h / 2)).toBe(-25)
  })

  it('rotates freehand points directly', () => {
    const r = rotateStroke(S('pen', [[10, 0], [20, 0]]), Math.PI / 2, 0, 0)
    expect(r.rotation).toBeUndefined()
    expect(r.points.map((p) => [Math.round(p[0]), Math.round(p[1])])).toEqual([[0, 10], [0, 20]])
  })
})

describe('lasso', () => {
  const square: [number, number][] = [[-10, -10], [200, -10], [200, 200], [-10, 200]]
  it('selects strokes fully inside only', () => {
    const inside = box('rect')
    const outside = S('rect', [[150, 150], [300, 300]])
    expect(strokesInLasso([inside, outside], square)).toEqual([inside.id])
  })

  it('selects nodes fully inside', () => {
    expect(nodesInLasso([{ id: 'a', x: 0, y: 0, w: 50, h: 50 }, { id: 'b', x: 190, y: 0, w: 50, h: 50 }], square)).toEqual(['a'])
  })

  it('needs at least three points', () => {
    expect(strokesInLasso([box('rect')], [[0, 0], [1, 1]])).toEqual([])
  })
})

describe('partial erase', () => {
  const pen = S('pen', Array.from({ length: 21 }, (_, i) => [i * 5, 0] as [number, number]))
  it('splits a pen stroke where the eraser crosses it', () => {
    const parts = eraseSegment(pen, 50, 0, 6)!
    expect(parts).toHaveLength(2)
    expect(parts[0].points.at(-1)![0]).toBeLessThan(50)
    expect(parts[1].points[0][0]).toBeGreaterThan(50)
    expect(new Set(parts.map((p) => p.id)).size).toBe(2)
  })

  it('leaves untouched strokes and other kinds alone', () => {
    expect(eraseSegment(pen, 50, 100, 6)).toBeNull()
    expect(eraseSegment(box('rect'), 0, 0, 6)).toBeNull()
  })

  it('erases a stroke completely when every point is inside', () => {
    expect(eraseSegment(S('pen', [[0, 0], [1, 0], [2, 0]]), 1, 0, 10)).toEqual([])
  })
})
