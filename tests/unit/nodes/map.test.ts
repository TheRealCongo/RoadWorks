import { describe, it, expect } from 'vitest'
import { buildSidc, parseSidc } from '../../../src/renderer/nodes/map/symbols'
import { hitItem, pointInPolygon, distToPath, moveItem, centroid, type MapItem } from '../../../src/renderer/nodes/map/model'

describe('map symbols', () => {
  it('builds 2525C SIDCs and parses them back', () => {
    const spec = { affiliation: 'H', unit: 'armor', echelon: 'E', hq: true } as const
    const sidc = buildSidc(spec)
    expect(sidc).toBe('SHGPUCA---AE---')
    expect(sidc).toHaveLength(15)
    expect(parseSidc(sidc)).toEqual(spec)
  })
  it('helicopters use the air dimension', () => {
    expect(buildSidc({ affiliation: 'F', unit: 'helo', echelon: '-', hq: false })).toBe('SFAPMHA----------'.slice(0, 15))
  })
})

describe('map geometry', () => {
  const sq: [number, number][] = [[0, 0], [10, 0], [10, 10], [0, 10]]
  it('point in polygon', () => {
    expect(pointInPolygon(sq, 5, 5)).toBe(true)
    expect(pointInPolygon(sq, 15, 5)).toBe(false)
  })
  it('distance to an open path', () => {
    expect(distToPath([[0, 0], [10, 0]], 5, 3, false)).toBeCloseTo(3)
  })
  it('hit testing respects layers and order', () => {
    const items: MapItem[] = [
      { id: 'a', layer: 'L1', kind: 'area', style: 'ao', points: sq, label: '', color: '#000' },
      { id: 's', layer: 'L2', kind: 'symbol', x: 5, y: 5, sidc: 'SFGPUCI--------', label: '', size: 30 }
    ]
    expect(hitItem(items, new Set(['L1', 'L2']), 5, 5, 2, () => 0)!.id).toBe('s')
    expect(hitItem(items, new Set(['L1']), 5, 5, 2, () => 0)!.id).toBe('a')
    expect(hitItem(items, new Set([]), 5, 5, 2, () => 0)).toBeNull()
  })
  it('moves lines and points', () => {
    const l: MapItem = { id: 'l', layer: 'L', kind: 'line', style: 'route', points: [[0, 0], [1, 1]], label: '', color: '' }
    moveItem(l, 2, 3)
    expect(l.kind === 'line' && l.points).toEqual([[2, 3], [3, 4]])
    expect(centroid([[0, 0], [2, 0], [2, 2], [0, 2]])).toEqual([1, 1])
  })
})
