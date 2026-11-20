import { describe, it, expect } from 'vitest'
import {
  createLevel,
  firstGids,
  tileAt,
  resizeLevel,
  floodFill,
  rectFill,
  toTiled,
  toTilesetJson,
  type LevelTileset
} from '../../../src/shared/level/tiled'

describe('createLevel', () => {
  it('builds a Blockout level with three layers', () => {
    const level = createLevel(4, 3, 32, 32)
    expect(level).toMatchObject({ width: 4, height: 3, tileW: 32, tileH: 32 })

    expect(level.tilesets).toHaveLength(1)
    const ts = level.tilesets[0]
    expect(ts).toMatchObject({
      id: 'ts1',
      name: 'Blockout',
      kind: 'builtin',
      columns: 8,
      count: 8,
      tileW: 32,
      tileH: 32
    })
    expect(ts.names).toEqual([
      'Floor',
      'Wall',
      'Water',
      'Cover',
      'Door',
      'Hazard',
      'Grass',
      'Road'
    ])
    expect(ts.colors).toEqual([
      '#8d939a',
      '#3b4148',
      '#3d7ab8',
      '#7a6a4f',
      '#b7863b',
      '#c8453c',
      '#5e8f4a',
      '#6b6b6b'
    ])

    expect(level.layers.map((l) => [l.id, l.name, l.kind])).toEqual([
      ['l1', 'Ground', 'tiles'],
      ['l2', 'Walls', 'tiles'],
      ['l3', 'Objects', 'objects']
    ])
    expect(level.layers[0].tiles).toHaveLength(12)
    expect(level.layers[0].tiles?.every((t) => t === 0)).toBe(true)
    expect(level.layers[1].tiles).toHaveLength(12)
    expect(level.layers[1].tiles?.every((t) => t === 0)).toBe(true)
    expect(level.layers[2].objects).toEqual([])
    expect(level.layers[0]).toMatchObject({ visible: true, locked: false, opacity: 1 })
  })
})

describe('firstGids', () => {
  it('gives one first gid per tileset', () => {
    const level = createLevel(1, 1, 16, 16)
    expect(firstGids(level)).toEqual([1])
  })

  it('accumulates tile counts across tilesets', () => {
    const level = createLevel(1, 1, 16, 16)
    level.tilesets.push({
      id: 'ts2',
      name: 'Extra',
      kind: 'image',
      tileW: 16,
      tileH: 16,
      columns: 4,
      count: 16
    })
    expect(firstGids(level)).toEqual([1, 9])
  })
})

describe('tileAt', () => {
  it('reads row-major gids and treats empties/out-of-bounds as zero', () => {
    const level = createLevel(3, 2, 16, 16)
    const ground = level.layers[0]
    expect(tileAt(level, ground, 0, 0)).toBe(0)
    ground.tiles![1 * 3 + 2] = 7
    expect(tileAt(level, ground, 2, 1)).toBe(7)
    expect(tileAt(level, ground, -1, 0)).toBe(0)
    expect(tileAt(level, ground, 3, 0)).toBe(0)
    expect(tileAt(level, ground, 0, 2)).toBe(0)
    expect(tileAt(level, level.layers[2], 0, 0)).toBe(0)
  })
})

describe('resizeLevel', () => {
  it('crops tiles anchored to the top-left', () => {
    const level = createLevel(4, 3, 10, 10)
    const ground = level.layers[0].tiles!
    for (let i = 0; i < ground.length; i++) ground[i] = i + 1

    const resized = resizeLevel(level, 2, 2)
    expect(resized.width).toBe(2)
    expect(resized.height).toBe(2)
    expect(resized.layers[0].tiles).toEqual([1, 2, 5, 6])
    expect(level.layers[0].tiles).toHaveLength(12)
    expect(resized).not.toBe(level)
  })

  it('pads new cells with zero when growing', () => {
    const level = createLevel(2, 2, 10, 10)
    const ground = level.layers[0].tiles!
    ground[0] = 1
    ground[1] = 2
    ground[2] = 3
    ground[3] = 4

    const resized = resizeLevel(level, 4, 3)
    expect(resized.layers[0].tiles).toEqual([1, 2, 0, 0, 3, 4, 0, 0, 0, 0, 0, 0])
  })

  it('keeps objects across a resize', () => {
    const level = createLevel(2, 2, 10, 10)
    level.layers[2].objects = [
      { id: 'o1', kind: 'spawn', x: 1, y: 1, name: 'Spawn', props: { team: 'red' } }
    ]
    const resized = resizeLevel(level, 5, 5)
    expect(resized.layers[2].objects).toEqual(level.layers[2].objects)
  })
})

describe('floodFill', () => {
  it('fills a 4-connected region and stops at a wall', () => {
    const w = 5
    const h = 5
    const tiles = new Array<number>(w * h).fill(0)
    for (let y = 0; y < h; y++) tiles[y * w + 2] = 1

    const out = floodFill(tiles, w, h, 0, 0, 7)
    expect(out[0]).toBe(7)
    expect(out[1]).toBe(7)
    expect(out[1 * w + 0]).toBe(7)
    expect(out[1 * w + 1]).toBe(7)
    expect(out[2]).toBe(1)
    expect(out[3]).toBe(0)
    expect(out[4]).toBe(0)
    expect(out[0 * w + 3]).toBe(0)
    expect(tiles[0]).toBe(0)
  })

  it('returns an identical copy when the value already matches', () => {
    const tiles = [1, 1, 0, 0]
    const out = floodFill(tiles, 2, 2, 0, 0, 1)
    expect(out).toEqual(tiles)
    expect(out).not.toBe(tiles)
  })

  it('handles a 500x500 grid without recursion overflow', () => {
    const size = 500
    const tiles = new Array<number>(size * size).fill(0)
    const out = floodFill(tiles, size, size, 0, 0, 3)
    expect(out).toHaveLength(size * size)
    expect(out.every((t) => t === 3)).toBe(true)
    expect(tiles[0]).toBe(0)
    expect(tiles[size * size - 1]).toBe(0)
  })
})

describe('rectFill', () => {
  it('accepts reversed corners', () => {
    const tiles = new Array<number>(20).fill(0)
    const out = rectFill(tiles, 5, 3, 2, 1, 0, 9)
    expect(out[0]).toBe(0)
    expect(out[1]).toBe(9)
    expect(out[3]).toBe(9)
    expect(out[2 * 5 + 3]).toBe(9)
    expect(out[0 * 5 + 4]).toBe(0)
    expect(out[3 * 5 + 0]).toBe(0)
  })

  it('clips to the grid bounds', () => {
    const tiles = new Array<number>(20).fill(0)
    const out = rectFill(tiles, 5, -5, -5, 2, 2, 1)
    expect(out[0]).toBe(1)
    expect(out[2 * 5 + 2]).toBe(1)
    expect(out[3 * 5 + 0]).toBe(0)
    expect(out[0 * 5 + 3]).toBe(0)
  })
})

describe('toTiled', () => {
  it('converts tile layers and objects, including point objects, to px', () => {
    const level = createLevel(2, 2, 32, 16)
    const ground = level.layers[0].tiles!
    ground[0] = 2
    ground[3] = 3
    level.layers[2].objects = [
      { id: 'o1', kind: 'spawn', x: 1, y: 0, w: 1, h: 2, name: 'Spawn', props: { team: 'red' } },
      { id: 'o2', kind: 'item', x: 0.5, y: 1.5, name: 'Pickup', props: {} }
    ]

    const map = toTiled(level, ['blockout.tsx']) as any
    expect(map).toMatchObject({
      type: 'map',
      version: '1.10',
      tiledversion: '1.11.0',
      orientation: 'orthogonal',
      renderorder: 'right-down',
      infinite: false,
      width: 2,
      height: 2,
      tilewidth: 32,
      tileheight: 16,
      compressionlevel: -1,
      nextlayerid: 4,
      nextobjectid: 3
    })

    expect(map.layers).toHaveLength(3)
    expect(map.layers[0]).toMatchObject({
      id: 1,
      name: 'Ground',
      type: 'tilelayer',
      width: 2,
      height: 2,
      x: 0,
      y: 0,
      opacity: 1,
      visible: true,
      data: [2, 0, 0, 3]
    })
    expect(map.layers[1]).toMatchObject({
      id: 2,
      name: 'Walls',
      type: 'tilelayer',
      data: [0, 0, 0, 0]
    })
    expect(map.layers[2]).toMatchObject({
      id: 3,
      name: 'Objects',
      type: 'objectgroup',
      draworder: 'topdown',
      x: 0,
      y: 0,
      opacity: 1,
      visible: true
    })

    const [a, b] = map.layers[2].objects
    expect(a).toEqual({
      id: 1,
      name: 'Spawn',
      type: 'spawn',
      x: 32,
      y: 0,
      width: 32,
      height: 32,
      rotation: 0,
      visible: true,
      properties: [{ name: 'team', type: 'string', value: 'red' }]
    })
    expect(b).toEqual({
      id: 2,
      name: 'Pickup',
      type: 'item',
      x: 16,
      y: 24,
      width: 0,
      height: 0,
      rotation: 0,
      visible: true,
      properties: [],
      point: true
    })

    expect(map.tilesets).toEqual([{ firstgid: 1, source: 'blockout.tsx' }])
  })

  it('emits firstgid per tileset source in order', () => {
    const level = createLevel(1, 1, 16, 16)
    level.tilesets.push({
      id: 'ts2',
      name: 'Extra',
      kind: 'image',
      tileW: 16,
      tileH: 16,
      columns: 4,
      count: 16
    })
    const map = toTiled(level, ['a.tsx', 'b.tsx']) as any
    expect(map.tilesets).toEqual([
      { firstgid: 1, source: 'a.tsx' },
      { firstgid: 9, source: 'b.tsx' }
    ])
  })
})

describe('toTilesetJson', () => {
  it('derives image size when not supplied', () => {
    const ts: LevelTileset = {
      id: 'ts1',
      name: 'Blockout',
      kind: 'builtin',
      tileW: 32,
      tileH: 32,
      columns: 8,
      count: 8
    }
    expect(toTilesetJson(ts, 'blockout.png')).toEqual({
      type: 'tileset',
      version: '1.10',
      tiledversion: '1.11.0',
      name: 'Blockout',
      tilewidth: 32,
      tileheight: 32,
      tilecount: 8,
      columns: 8,
      margin: 0,
      spacing: 0,
      image: 'blockout.png',
      imagewidth: 256,
      imageheight: 32
    })
  })

  it('honours explicit image dimensions', () => {
    const ts: LevelTileset = {
      id: 'ts2',
      name: 'Custom',
      kind: 'image',
      tileW: 16,
      tileH: 8,
      columns: 4,
      count: 10,
      imageW: 64,
      imageH: 64
    }
    const out = toTilesetJson(ts, 'custom.png') as any
    expect(out.imagewidth).toBe(64)
    expect(out.imageheight).toBe(64)
    expect(out.tilecount).toBe(10)
    expect(out.tilewidth).toBe(16)
    expect(out.tileheight).toBe(8)
  })
})
