import type { AssetInfo } from '@shared/api'
import type { MapCalib } from '@shared/map/geo'

export type Pt = [number, number]

interface Base {
  id: string
  layer: string
}
export interface SymbolItem extends Base { kind: 'symbol'; x: number; y: number; sidc: string; label: string; size: number }
export interface LabelItem extends Base { kind: 'label'; x: number; y: number; text: string; color: string; size: number }
export interface LineItem extends Base { kind: 'line'; style: 'route' | 'phase' | 'boundary' | 'axis'; points: Pt[]; label: string; color: string }
export interface AreaItem extends Base { kind: 'area'; style: 'objective' | 'ao' | 'nai' | 'zone'; points: Pt[]; label: string; color: string }
export interface RingItem extends Base { kind: 'ring'; x: number; y: number; radiusM: number; label: string; color: string }
export type MapItem = SymbolItem | LabelItem | LineItem | AreaItem | RingItem

export interface MapLayer {
  id: string
  name: string
  visible: boolean
  locked: boolean
}

export interface MapData {
  title: string
  asset: AssetInfo | null
  /** Size of the map image in pixels (or of the blank sheet). */
  natural: { w: number; h: number }
  calib: MapCalib
  preset: string
  gridDigits: 6 | 8 | 10
  showGrid: boolean
  layers: MapLayer[]
  items: MapItem[]
}

export const PRESETS = [
  { id: 'everon', name: 'Everon (12.8 km)', widthM: 12800, heightM: 12800 },
  { id: 'arland', name: 'Arland (4.1 km)', widthM: 4096, heightM: 4096 },
  { id: 'custom', name: 'Custom size', widthM: 0, heightM: 0 }
]

export const COLORS = ['#2f6fe0', '#d8312a', '#1f9d55', '#e8a317', '#7b3fd1', '#111111', '#ffffff']
export const DEFAULT_COLOR: Record<string, string> = { route: '#2f6fe0', phase: '#111111', boundary: '#111111', axis: '#2f6fe0', objective: '#d8312a', ao: '#111111', nai: '#e8a317', zone: '#7b3fd1' }

export function centroid(pts: Pt[]): Pt {
  if (pts.length === 0) return [0, 0]
  let x = 0
  let y = 0
  for (const p of pts) {
    x += p[0]
    y += p[1]
  }
  return [x / pts.length, y / pts.length]
}

/** Metres per image pixel along x. */
export function metresPerPx(d: MapData): number {
  return d.calib.widthM / d.natural.w
}

export function itemBounds(it: MapItem): { x: number; y: number; w: number; h: number } {
  if (it.kind === 'line' || it.kind === 'area') {
    const xs = it.points.map((p) => p[0])
    const ys = it.points.map((p) => p[1])
    return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) }
  }
  return { x: it.x, y: it.y, w: 0, h: 0 }
}

export function moveItem(it: MapItem, dx: number, dy: number): void {
  if (it.kind === 'line' || it.kind === 'area') it.points = it.points.map(([x, y]) => [x + dx, y + dy] as Pt)
  else {
    it.x += dx
    it.y += dy
  }
}

/** Distance from point to a polyline (closed when `closed`). */
export function distToPath(pts: Pt[], x: number, y: number, closed: boolean): number {
  let best = Infinity
  const n = pts.length
  for (let i = 0; i < n - (closed ? 0 : 1); i++) {
    const a = pts[i]
    const b = pts[(i + 1) % n]
    const dx = b[0] - a[0]
    const dy = b[1] - a[1]
    const l2 = dx * dx + dy * dy
    let t = l2 ? ((x - a[0]) * dx + (y - a[1]) * dy) / l2 : 0
    t = Math.max(0, Math.min(1, t))
    best = Math.min(best, Math.hypot(x - (a[0] + t * dx), y - (a[1] + t * dy)))
  }
  return best
}

export function pointInPolygon(pts: Pt[], x: number, y: number): boolean {
  let inside = false
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i]
    const [xj, yj] = pts[j]
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

/** Topmost item under a map point, within `tol` map pixels. */
export function hitItem(items: MapItem[], visibleLayers: Set<string>, x: number, y: number, tol: number, ringPx: (it: RingItem) => number): MapItem | null {
  for (let i = items.length - 1; i >= 0; i--) {
    const it = items[i]
    if (!visibleLayers.has(it.layer)) continue
    if (it.kind === 'symbol' || it.kind === 'label') {
      if (Math.hypot(it.x - x, it.y - y) <= tol * 2.2) return it
    } else if (it.kind === 'line') {
      if (distToPath(it.points, x, y, false) <= tol) return it
    } else if (it.kind === 'area') {
      if (distToPath(it.points, x, y, true) <= tol || pointInPolygon(it.points, x, y)) return it
    } else if (it.kind === 'ring') {
      const r = ringPx(it)
      if (Math.abs(Math.hypot(it.x - x, it.y - y) - r) <= tol || Math.hypot(it.x - x, it.y - y) <= tol) return it
    }
  }
  return null
}
