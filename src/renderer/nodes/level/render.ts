import type { LevelData, LevelObject, LevelTileset } from '@shared/level/tiled'
import type { ViewTransform } from './levelMath'

export interface LevelRenderOptions {
  images?: Record<string, HTMLImageElement>
  grid?: boolean
  hover?: { x: number; y: number } | null
  selectedObjectId?: string | null
  rectPreview?: { x0: number; y0: number; x1: number; y1: number } | null
}

export const OBJECT_COLORS: Record<LevelObject['kind'], string> = {
  spawn: '#43a047',
  item: '#1e88e5',
  enemy: '#e53935',
  trigger: '#fb8c00',
  note: '#9e9e9e'
}

const LABEL_FONT = '600 11px system-ui, sans-serif'

/** Maps a global tile id back to its tileset and local tile index. */
export function gidToTile(level: LevelData, gid: number): { ts: LevelTileset; local: number } | null {
  if (gid <= 0) return null
  let next = 1
  for (const ts of level.tilesets) {
    if (gid >= next && gid < next + ts.count) return { ts, local: gid - next }
    next += ts.count
  }
  return null
}

export function drawTile(
  ctx: CanvasRenderingContext2D,
  level: LevelData,
  ts: LevelTileset,
  local: number,
  tx: number,
  ty: number,
  view: ViewTransform,
  images: Record<string, HTMLImageElement> = {}
): void {
  const w = level.tileW * view.zoom
  const h = level.tileH * view.zoom
  const x = view.x + tx * w
  const y = view.y + ty * h
  if (ts.kind === 'builtin') {
    ctx.fillStyle = ts.colors?.[local] ?? '#8a8f96'
    ctx.fillRect(x, y, w, h)
    return
  }
  const img = images[ts.id]
  if (!img) {
    ctx.fillStyle = '#2f343b'
    ctx.fillRect(x, y, w, h)
    return
  }
  const col = local % ts.columns
  const row = Math.floor(local / ts.columns)
  ctx.drawImage(img, col * ts.tileW, row * ts.tileH, ts.tileW, ts.tileH, x, y, w, h)
}

/** Draws one tileset tile into a square `size` swatch (used by the palette). */
export function drawTilesetTile(
  ctx: CanvasRenderingContext2D,
  ts: LevelTileset,
  local: number,
  size: number,
  images: Record<string, HTMLImageElement> = {}
): void {
  ctx.clearRect(0, 0, size, size)
  if (ts.kind === 'builtin') {
    ctx.fillStyle = ts.colors?.[local] ?? '#8a8f96'
    ctx.fillRect(0, 0, size, size)
    return
  }
  const img = images[ts.id]
  if (!img) {
    ctx.fillStyle = '#2f343b'
    ctx.fillRect(0, 0, size, size)
    return
  }
  const col = local % ts.columns
  const row = Math.floor(local / ts.columns)
  ctx.drawImage(img, col * ts.tileW, row * ts.tileH, ts.tileW, ts.tileH, 0, 0, size, size)
}

export function drawObject(
  ctx: CanvasRenderingContext2D,
  level: LevelData,
  o: LevelObject,
  view: ViewTransform,
  selected: boolean
): void {
  const tileW = level.tileW * view.zoom
  const tileH = level.tileH * view.zoom
  const x = view.x + o.x * tileW
  const y = view.y + o.y * tileH
  const color = OBJECT_COLORS[o.kind] ?? OBJECT_COLORS.note

  if (o.kind === 'trigger') {
    const w = (o.w ?? 1) * tileW
    const h = (o.h ?? 1) * tileH
    ctx.fillStyle = 'rgba(251, 140, 0, 0.28)'
    ctx.fillRect(x, y, w, h)
    ctx.strokeStyle = color
    ctx.lineWidth = selected ? 2.5 : 1.5
    ctx.strokeRect(x, y, w, h)
    return
  }

  const cx = x + tileW / 2
  const cy = y + tileH / 2
  const r = Math.min(tileW, tileH) * 0.42
  ctx.fillStyle = color
  ctx.strokeStyle = selected ? '#ffffff' : 'rgba(0, 0, 0, 0.35)'
  ctx.lineWidth = selected ? 2 : 1
  ctx.beginPath()
  ctx.moveTo(cx, cy - r)
  ctx.lineTo(cx + r, cy)
  ctx.lineTo(cx, cy + r)
  ctx.lineTo(cx - r, cy)
  ctx.closePath()
  ctx.fill()
  ctx.stroke()

  const label = o.name || o.kind
  ctx.font = LABEL_FONT
  ctx.lineWidth = 3
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.65)'
  ctx.strokeText(label, cx + r + 4, cy + 4)
  ctx.fillStyle = '#ffffff'
  ctx.fillText(label, cx + r + 4, cy + 4)
}

function drawGrid(ctx: CanvasRenderingContext2D, level: LevelData, view: ViewTransform): void {
  const w = level.width * level.tileW * view.zoom
  const h = level.height * level.tileH * view.zoom
  ctx.strokeStyle = 'rgba(128, 138, 148, 0.28)'
  ctx.lineWidth = 1
  ctx.beginPath()
  for (let x = 0; x <= level.width; x++) {
    const px = view.x + x * level.tileW * view.zoom
    ctx.moveTo(px, view.y)
    ctx.lineTo(px, view.y + h)
  }
  for (let y = 0; y <= level.height; y++) {
    const py = view.y + y * level.tileH * view.zoom
    ctx.moveTo(view.x, py)
    ctx.lineTo(view.x + w, py)
  }
  ctx.stroke()
}

function drawHover(
  ctx: CanvasRenderingContext2D,
  level: LevelData,
  view: ViewTransform,
  cell: { x: number; y: number }
): void {
  ctx.fillStyle = 'rgba(255, 255, 255, 0.16)'
  ctx.fillRect(
    view.x + cell.x * level.tileW * view.zoom,
    view.y + cell.y * level.tileH * view.zoom,
    level.tileW * view.zoom,
    level.tileH * view.zoom
  )
}

function drawRectPreview(
  ctx: CanvasRenderingContext2D,
  level: LevelData,
  view: ViewTransform,
  r: { x0: number; y0: number; x1: number; y1: number }
): void {
  const minX = Math.min(r.x0, r.x1)
  const maxX = Math.max(r.x0, r.x1)
  const minY = Math.min(r.y0, r.y1)
  const maxY = Math.max(r.y0, r.y1)
  const x = view.x + minX * level.tileW * view.zoom
  const y = view.y + minY * level.tileH * view.zoom
  const w = (maxX - minX + 1) * level.tileW * view.zoom
  const h = (maxY - minY + 1) * level.tileH * view.zoom
  ctx.fillStyle = 'rgba(80, 160, 255, 0.24)'
  ctx.fillRect(x, y, w, h)
  ctx.strokeStyle = 'rgba(120, 185, 255, 0.9)'
  ctx.lineWidth = 1.5
  ctx.strokeRect(x, y, w, h)
}

/** Renders every visible layer (bottom to top) plus overlays into the given context. */
export function renderLevel(
  ctx: CanvasRenderingContext2D,
  level: LevelData,
  view: ViewTransform,
  opts: LevelRenderOptions = {}
): void {
  const images = opts.images ?? {}
  for (const layer of level.layers) {
    if (!layer.visible) continue
    ctx.save()
    ctx.globalAlpha = layer.opacity
    if (layer.kind === 'tiles') {
      const tiles = layer.tiles
      if (tiles) {
        for (let ty = 0; ty < level.height; ty++) {
          for (let tx = 0; tx < level.width; tx++) {
            const gid = tiles[ty * level.width + tx]
            if (!gid) continue
            const t = gidToTile(level, gid)
            if (t) drawTile(ctx, level, t.ts, t.local, tx, ty, view, images)
          }
        }
      }
    } else {
      const objects = layer.objects ?? []
      for (const o of objects) drawObject(ctx, level, o, view, o.id === opts.selectedObjectId)
    }
    ctx.restore()
  }
  if (opts.grid) drawGrid(ctx, level, view)
  if (opts.hover) drawHover(ctx, level, view, opts.hover)
  if (opts.rectPreview) drawRectPreview(ctx, level, view, opts.rectPreview)
}
