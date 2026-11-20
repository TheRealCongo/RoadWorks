import { describe, it, expect } from 'vitest'
import { computeGuides, rectBorderPoint, boundsOf } from '../../../src/renderer/canvas/geometry'

describe('computeGuides', () => {
  const other = { x: 100, y: 100, w: 200, h: 100 }
  it('snaps left edges within the threshold', () => {
    const g = computeGuides({ x: 104, y: 400, w: 50, h: 50 }, [other], 6)
    expect(g.dx).toBe(-4)
    expect(g.lines.some((l) => l.x === 100)).toBe(true)
  })
  it('snaps centers', () => {
    const g = computeGuides({ x: 173, y: 400, w: 50, h: 50 }, [other], 6)
    expect(g.dx).toBe(2) // center 198 -> 200
  })
  it('ignores rects beyond the threshold', () => {
    const g = computeGuides({ x: 120, y: 400, w: 50, h: 50 }, [other], 6)
    expect(g.dx).toBe(0)
    expect(g.lines.filter((l) => l.x !== undefined)).toHaveLength(0)
  })
  it('snaps vertically too', () => {
    const g = computeGuides({ x: 600, y: 197, w: 50, h: 50 }, [other], 6)
    expect(g.dy).toBe(3) // top 197 -> bottom 200
  })
})

describe('rectBorderPoint', () => {
  it('exits through the right side', () => {
    expect(rectBorderPoint({ x: 0, y: 0, w: 100, h: 50 }, 500, 25)).toEqual({ x: 100, y: 25 })
  })
  it('exits through the top', () => {
    expect(rectBorderPoint({ x: 0, y: 0, w: 100, h: 50 }, 50, -500)).toEqual({ x: 50, y: 0 })
  })
})

describe('boundsOf', () => {
  it('unions rects', () => {
    expect(boundsOf([{ x: 0, y: 0, w: 10, h: 10 }, { x: 20, y: -5, w: 5, h: 5 }])).toEqual({ x: 0, y: -5, w: 25, h: 15 })
    expect(boundsOf([])).toBeNull()
  })
})
