import { describe, it, expect } from 'vitest'
import {
  activeObjectLayer,
  activeTileLayer,
  cellsInRect,
  cellsOnLine,
  objectAt,
  screenToCell
} from '../../../src/renderer/nodes/level/levelMath'
import { createLevel, type LevelLayer } from '../../../src/shared/level/tiled'

describe('screenToCell', () => {
  it('converts screen pixels to integer tile cells at zoom 1', () => {
    const view = { x: 0, y: 0, zoom: 1 }
    expect(screenToCell(view, 0, 0, 32, 32)).toEqual({ x: 0, y: 0 })
    expect(screenToCell(view, 31.9, 63.9, 32, 32)).toEqual({ x: 0, y: 1 })
    expect(screenToCell(view, 32, 64, 32, 32)).toEqual({ x: 1, y: 2 })
    expect(screenToCell(view, -1, -1, 32, 32)).toEqual({ x: -1, y: -1 })
  })

  it('accounts for view offset and zoom', () => {
    const view = { x: 100, y: 50, zoom: 2 }
    expect(screenToCell(view, 100, 50, 32, 32)).toEqual({ x: 0, y: 0 })
    expect(screenToCell(view, 100 + 64, 50 + 32, 32, 32)).toEqual({ x: 1, y: 0 })
  })
})

describe('cellsInRect', () => {
  it('lists every cell in the inclusive rectangle', () => {
    expect(cellsInRect(0, 0, 2, 1)).toEqual([
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 2, y: 0 },
      { x: 0, y: 1 },
      { x: 1, y: 1 },
      { x: 2, y: 1 }
    ])
  })

  it('accepts reversed corners and floors fractions', () => {
    expect(cellsInRect(2, 1, 0, 0)).toEqual([
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 2, y: 0 },
      { x: 0, y: 1 },
      { x: 1, y: 1 },
      { x: 2, y: 1 }
    ])
    expect(cellsInRect(1.9, 1.9, 0, 0)).toEqual([
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 0, y: 1 },
      { x: 1, y: 1 }
    ])
  })
})

describe('cellsOnLine', () => {
  it('walks a straight horizontal line', () => {
    expect(cellsOnLine(0, 0, 3, 0)).toEqual([
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 2, y: 0 },
      { x: 3, y: 0 }
    ])
  })

  it('walks a diagonal and is symmetric in reverse', () => {
    expect(cellsOnLine(0, 0, 2, 2)).toEqual([
      { x: 0, y: 0 },
      { x: 1, y: 1 },
      { x: 2, y: 2 }
    ])
    expect(cellsOnLine(2, 2, 0, 0)).toEqual([
      { x: 2, y: 2 },
      { x: 1, y: 1 },
      { x: 0, y: 0 }
    ])
  })
})

describe('objectAt', () => {
  const objects: LevelLayer = {
    id: 'o',
    name: 'Objects',
    kind: 'objects',
    visible: true,
    locked: false,
    opacity: 1,
    objects: [
      { id: 'a', kind: 'spawn', x: 0, y: 0, w: 1, h: 1, name: 'Spawn', props: {} },
      { id: 'b', kind: 'item', x: 2, y: 2, name: 'Pickup', props: {} }
    ]
  }

  it('returns the topmost object whose bounds contain the point', () => {
    expect(objectAt(objects, 0.5, 0.5)?.id).toBe('a')
    expect(objectAt(objects, 2.9, 2.9)?.id).toBe('b')
    expect(objectAt(objects, 5, 5)).toBeNull()
  })

  it('treats missing w/h as a 1x1 tile and honours trigger size', () => {
    const layer: LevelLayer = {
      id: 't',
      name: 'Triggers',
      kind: 'objects',
      visible: true,
      locked: false,
      opacity: 1,
      objects: [{ id: 'tr', kind: 'trigger', x: 1, y: 1, w: 2, h: 2, name: 'Zone', props: {} }]
    }
    expect(objectAt(layer, 1.0, 1.0)?.id).toBe('tr')
    expect(objectAt(layer, 2.9, 2.9)?.id).toBe('tr')
    expect(objectAt(layer, 3.0, 3.0)).toBeNull()
  })

  it('ignores tile layers', () => {
    const level = createLevel(2, 2, 32, 32)
    expect(objectAt(level.layers[0], 0, 0)).toBeNull()
  })
})

describe('activeTileLayer / activeObjectLayer', () => {
  it('uses the selected layer when it matches the requested kind', () => {
    const level = createLevel(4, 3, 32, 32)
    expect(activeTileLayer(level, 'l2')?.id).toBe('l2')
    expect(activeObjectLayer(level, 'l3')?.id).toBe('l3')
  })

  it('falls back to the first tile layer or the topmost object layer', () => {
    const level = createLevel(4, 3, 32, 32)
    expect(activeTileLayer(level, 'l3')?.id).toBe('l1')
    expect(activeTileLayer(level, 'missing')?.id).toBe('l1')
    expect(activeObjectLayer(level, 'l1')?.id).toBe('l3')
    level.layers.push({ id: 'l4', name: 'More', kind: 'objects', visible: true, locked: false, opacity: 1, objects: [] })
    expect(activeObjectLayer(level, 'l1')?.id).toBe('l4')
  })
})
