import { describe, it, expect } from 'vitest'
import { hitStroke, strokeShape } from '../../../src/renderer/features/draw/strokes'
import type { Stroke } from '../../../src/shared/model'

const st = (kind: Stroke['kind'], points: [number, number][], size = 4): Stroke => ({
  id: 's', kind, points: points.map(([x, y]) => [x, y, 0.5]), color: '#fff', size, opacity: 1
})

describe('hitStroke', () => {
  it('hits near a pen segment and misses far away', () => {
    const s = st('pen', [[0, 0], [100, 0]])
    expect(hitStroke(s, 50, 3, 1)).toBe(true)
    expect(hitStroke(s, 50, 10, 1)).toBe(false)
  })
  it('rect hit testing uses the outline, not the inside', () => {
    const s = st('rect', [[0, 0], [100, 100]])
    expect(hitStroke(s, 0, 50, 2)).toBe(true)
    expect(hitStroke(s, 50, 50, 2)).toBe(false)
  })
  it('ellipse outline is hit', () => {
    const s = st('ellipse', [[0, 0], [100, 50]])
    expect(hitStroke(s, 100, 25, 2)).toBe(true)
    expect(hitStroke(s, 50, 25, 2)).toBe(false)
  })
})

describe('strokeShape', () => {
  it('pen strokes produce a filled outline', () => {
    expect(strokeShape(st('pen', [[0, 0], [10, 10], [20, 5]])).fill).toMatch(/^M/)
  })
  it('arrows have a head', () => {
    const sh = strokeShape(st('arrow', [[0, 0], [100, 0]]))
    expect(sh.line).toBe('M0 0 L100 0')
    expect(sh.arrowHead).toBeTruthy()
  })
})
