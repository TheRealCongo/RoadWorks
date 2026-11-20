/** 2D tile level data and export to the Tiled map editor JSON format. */

export interface LevelTileset {
  id: string
  name: string
  kind: 'builtin' | 'image'
  tileW: number
  tileH: number
  columns: number
  count: number
  imageAssetId?: string
  imageW?: number
  imageH?: number
  colors?: string[]
  names?: string[]
}

/** x, y, w, h are in TILE units (floats allowed). */
export interface LevelObject {
  id: string
  kind: 'spawn' | 'item' | 'enemy' | 'trigger' | 'note'
  x: number
  y: number
  w?: number
  h?: number
  name: string
  props: Record<string, string>
}

export interface LevelLayer {
  id: string
  name: string
  kind: 'tiles' | 'objects'
  visible: boolean
  locked: boolean
  opacity: number
  /** length width*height, row-major, 0 = empty, otherwise a global tile id. */
  tiles?: number[]
  objects?: LevelObject[]
}

export interface LevelData {
  width: number
  height: number
  tileW: number
  tileH: number
  tilesets: LevelTileset[]
  layers: LevelLayer[]
}

const BLOCKOUT_NAMES = [
  'Floor',
  'Wall',
  'Water',
  'Cover',
  'Door',
  'Hazard',
  'Grass',
  'Road'
]

const BLOCKOUT_COLORS = [
  '#8d939a',
  '#3b4148',
  '#3d7ab8',
  '#7a6a4f',
  '#b7863b',
  '#c8453c',
  '#5e8f4a',
  '#6b6b6b'
]

export function createLevel(
  width: number,
  height: number,
  tileW: number,
  tileH: number
): LevelData {
  const emptyTiles = (): number[] => new Array<number>(width * height).fill(0)
  return {
    width,
    height,
    tileW,
    tileH,
    tilesets: [
      {
        id: 'ts1',
        name: 'Blockout',
        kind: 'builtin',
        tileW,
        tileH,
        columns: 8,
        count: 8,
        colors: [...BLOCKOUT_COLORS],
        names: [...BLOCKOUT_NAMES]
      }
    ],
    layers: [
      {
        id: 'l1',
        name: 'Ground',
        kind: 'tiles',
        visible: true,
        locked: false,
        opacity: 1,
        tiles: emptyTiles()
      },
      {
        id: 'l2',
        name: 'Walls',
        kind: 'tiles',
        visible: true,
        locked: false,
        opacity: 1,
        tiles: emptyTiles()
      },
      {
        id: 'l3',
        name: 'Objects',
        kind: 'objects',
        visible: true,
        locked: false,
        opacity: 1,
        objects: []
      }
    ]
  }
}

export function firstGids(level: LevelData): number[] {
  const gids: number[] = []
  let next = 1
  for (const ts of level.tilesets) {
    gids.push(next)
    next += ts.count
  }
  return gids
}

export function tileAt(
  level: LevelData,
  layer: LevelLayer,
  x: number,
  y: number
): number {
  if (layer.kind !== 'tiles' || !layer.tiles) return 0
  if (x < 0 || y < 0 || x >= level.width || y >= level.height) return 0
  return layer.tiles[y * level.width + x] ?? 0
}

export function resizeLevel(
  level: LevelData,
  width: number,
  height: number
): LevelData {
  const layers: LevelLayer[] = level.layers.map((layer) => {
    if (layer.kind !== 'tiles') return { ...layer }
    const tiles = new Array<number>(width * height).fill(0)
    if (layer.tiles) {
      const copyW = Math.min(level.width, width)
      const copyH = Math.min(level.height, height)
      for (let y = 0; y < copyH; y++) {
        for (let x = 0; x < copyW; x++) {
          tiles[y * width + x] = layer.tiles[y * level.width + x]
        }
      }
    }
    return { ...layer, tiles }
  })
  return {
    width,
    height,
    tileW: level.tileW,
    tileH: level.tileH,
    tilesets: level.tilesets.map((ts) => ({ ...ts })),
    layers
  }
}

export function floodFill(
  tiles: number[],
  w: number,
  h: number,
  x: number,
  y: number,
  value: number
): number[] {
  const out = tiles.slice()
  if (w <= 0 || h <= 0 || x < 0 || y < 0 || x >= w || y >= h) return out
  const start = y * w + x
  const target = out[start]
  if (target === value) return out

  const stack: number[] = [start]
  while (stack.length > 0) {
    const idx = stack.pop() as number
    if (out[idx] !== target) continue
    out[idx] = value
    const cx = idx % w
    const cy = (idx - cx) / w
    if (cx > 0) stack.push(idx - 1)
    if (cx < w - 1) stack.push(idx + 1)
    if (cy > 0) stack.push(idx - w)
    if (cy < h - 1) stack.push(idx + w)
  }
  return out
}

export function rectFill(
  tiles: number[],
  w: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  value: number
): number[] {
  const out = tiles.slice()
  if (w <= 0) return out
  const h = Math.floor(out.length / w)
  const minX = Math.max(0, Math.min(x0, x1))
  const maxX = Math.min(w - 1, Math.max(x0, x1))
  const minY = Math.max(0, Math.min(y0, y1))
  const maxY = Math.min(h - 1, Math.max(y0, y1))
  for (let y = Math.ceil(minY); y <= Math.floor(maxY); y++) {
    for (let x = Math.ceil(minX); x <= Math.floor(maxX); x++) {
      out[y * w + x] = value
    }
  }
  return out
}

export function toTiled(level: LevelData, tilesetSources: string[]): object {
  let objectId = 0

  const layers = level.layers.map((layer, index) => {
    const id = index + 1
    if (layer.kind === 'tiles') {
      return {
        id,
        name: layer.name,
        type: 'tilelayer',
        width: level.width,
        height: level.height,
        x: 0,
        y: 0,
        opacity: layer.opacity,
        visible: layer.visible,
        data: (layer.tiles ?? []).slice()
      }
    }

    const objects = (layer.objects ?? []).map((o) => {
      objectId += 1
      const isPoint = o.w === undefined && o.h === undefined
      const object: Record<string, unknown> = {
        id: objectId,
        name: o.name,
        type: o.kind,
        x: o.x * level.tileW,
        y: o.y * level.tileH,
        width: (o.w ?? 0) * level.tileW,
        height: (o.h ?? 0) * level.tileH,
        rotation: 0,
        visible: true,
        properties: Object.entries(o.props).map(([name, value]) => ({
          name,
          type: 'string',
          value
        }))
      }
      if (isPoint) object.point = true
      return object
    })

    return {
      id,
      name: layer.name,
      type: 'objectgroup',
      draworder: 'topdown',
      x: 0,
      y: 0,
      opacity: layer.opacity,
      visible: layer.visible,
      objects
    }
  })

  const gids = firstGids(level)
  const tilesets = level.tilesets.map((_, index) => ({
    firstgid: gids[index],
    source: tilesetSources[index]
  }))

  return {
    type: 'map',
    version: '1.10',
    tiledversion: '1.11.0',
    orientation: 'orthogonal',
    renderorder: 'right-down',
    infinite: false,
    width: level.width,
    height: level.height,
    tilewidth: level.tileW,
    tileheight: level.tileH,
    compressionlevel: -1,
    nextlayerid: level.layers.length + 1,
    nextobjectid: objectId + 1,
    layers,
    tilesets
  }
}

export function toTilesetJson(ts: LevelTileset, imageFileName: string): object {
  return {
    type: 'tileset',
    version: '1.10',
    tiledversion: '1.11.0',
    name: ts.name,
    tilewidth: ts.tileW,
    tileheight: ts.tileH,
    tilecount: ts.count,
    columns: ts.columns,
    margin: 0,
    spacing: 0,
    image: imageFileName,
    imagewidth: ts.imageW ?? ts.columns * ts.tileW,
    imageheight: ts.imageH ?? Math.ceil(ts.count / ts.columns) * ts.tileH
  }
}
