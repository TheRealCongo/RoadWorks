import type { LevelData, LevelLayer, LevelObject } from '@shared/level/tiled'

export interface ViewTransform {
  x: number
  y: number
  zoom: number
}

/** Screen pixel coordinates -> integer tile cell, given the tile size at zoom 1. */
export function screenToCell(
  view: ViewTransform,
  px: number,
  py: number,
  tileW: number,
  tileH: number
): { x: number; y: number } {
  return {
    x: Math.floor((px - view.x) / (tileW * view.zoom)),
    y: Math.floor((py - view.y) / (tileH * view.zoom))
  }
}

/** Every integer cell in the inclusive rectangle between two tile coordinates. */
export function cellsInRect(
  x0: number,
  y0: number,
  x1: number,
  y1: number
): { x: number; y: number }[] {
  const minX = Math.floor(Math.min(x0, x1))
  const maxX = Math.floor(Math.max(x0, x1))
  const minY = Math.floor(Math.min(y0, y1))
  const maxY = Math.floor(Math.max(y0, y1))
  const out: { x: number; y: number }[] = []
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) out.push({ x, y })
  }
  return out
}

/** Topmost object on an object layer whose bounds contain the given (fractional) tile. */
export function objectAt(layer: LevelLayer, tileX: number, tileY: number): LevelObject | null {
  if (layer.kind !== 'objects') return null
  const objects = layer.objects ?? []
  for (let i = objects.length - 1; i >= 0; i--) {
    const o = objects[i]
    const w = o.w ?? 1
    const h = o.h ?? 1
    if (tileX >= o.x && tileX < o.x + w && tileY >= o.y && tileY < o.y + h) return o
  }
  return null
}

/** Every integer cell on the straight line between two cells (Bresenham). */
export function cellsOnLine(x0: number, y0: number, x1: number, y1: number): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = []
  let x = x0
  let y = y0
  const dx = Math.abs(x1 - x0)
  const dy = -Math.abs(y1 - y0)
  const sx = x0 < x1 ? 1 : -1
  const sy = y0 < y1 ? 1 : -1
  let err = dx + dy
  for (;;) {
    out.push({ x, y })
    if (x === x1 && y === y1) break
    const e2 = 2 * err
    if (e2 >= dy) {
      err += dy
      x += sx
    }
    if (e2 <= dx) {
      err += dx
      y += sy
    }
  }
  return out
}

/** The layer tiles are painted into: the selected layer when it is a tile layer, else the first tile layer. */
export function activeTileLayer(level: LevelData, selectedId: string): LevelLayer | null {
  const sel = level.layers.find((l) => l.id === selectedId)
  if (sel?.kind === 'tiles') return sel
  return level.layers.find((l) => l.kind === 'tiles') ?? null
}

/** The layer objects are placed into: the selected layer when it is an object layer, else the topmost object layer. */
export function activeObjectLayer(level: LevelData, selectedId: string): LevelLayer | null {
  const sel = level.layers.find((l) => l.id === selectedId)
  if (sel?.kind === 'objects') return sel
  for (let i = level.layers.length - 1; i >= 0; i--) {
    if (level.layers[i].kind === 'objects') return level.layers[i]
  }
  return null
}
