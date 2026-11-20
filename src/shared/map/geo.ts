/** Military map grid math for the op-planning map node. */

export interface MapCalib {
  /** Real width of the whole map image in metres. */
  widthM: number
  /** Real height of the whole map image in metres. */
  heightM: number
  /** Grid origin corner: bottom-left (northing up) or top-left (northing down). */
  origin: 'bl' | 'tl'
}

/** Easting/northing in metres from the grid origin. */
export interface GridPoint {
  e: number
  n: number
}

export function pxToM(
  p: { x: number; y: number },
  imgW: number,
  imgH: number,
  c: MapCalib
): GridPoint {
  const e = (p.x / imgW) * c.widthM
  const n =
    c.origin === 'bl' ? ((imgH - p.y) / imgH) * c.heightM : (p.y / imgH) * c.heightM
  return { e, n }
}

export function mToPx(
  m: GridPoint,
  imgW: number,
  imgH: number,
  c: MapCalib
): { x: number; y: number } {
  const x = (m.e / c.widthM) * imgW
  const y =
    c.origin === 'bl' ? imgH - (m.n / c.heightM) * imgH : (m.n / c.heightM) * imgH
  return { x, y }
}

const GRID_MOD = 100000

/** Number of metres represented by the least significant grid figure. */
function gridUnit(digits: 4 | 6 | 8 | 10): number {
  const figures = digits / 2
  return Math.pow(10, 5 - figures)
}

function pad(value: number, width: number): string {
  return String(value).padStart(width, '0')
}

export function gridRef(e: number, n: number, digits: 4 | 6 | 8 | 10): string {
  const figures = digits / 2
  const unit = gridUnit(digits)
  let ev = e % GRID_MOD
  let nv = n % GRID_MOD
  if (ev < 0) ev = 0
  if (nv < 0) nv = 0
  const easting = pad(Math.floor(ev / unit), figures)
  const northing = pad(Math.floor(nv / unit), figures)
  return `${easting} ${northing}`
}

export function parseGridRef(ref: string): GridPoint | null {
  if (typeof ref !== 'string') return null
  const compact = ref.replace(/\s+/g, '')
  if (!/^\d+$/.test(compact)) return null
  const len = compact.length
  if (len < 4 || len > 10 || len % 2 !== 0) return null
  const figures = len / 2
  const unit = gridUnit((len as 4 | 6 | 8 | 10))
  const e = Number(compact.slice(0, figures)) * unit
  const n = Number(compact.slice(figures)) * unit
  if (!Number.isFinite(e) || !Number.isFinite(n)) return null
  return { e, n }
}

export function distance(a: GridPoint, b: GridPoint): number {
  const de = b.e - a.e
  const dn = b.n - a.n
  return Math.sqrt(de * de + dn * dn)
}

export function bearingDeg(a: GridPoint, b: GridPoint): number {
  const de = b.e - a.e
  const dn = b.n - a.n
  const deg = (Math.atan2(de, dn) * 180) / Math.PI
  return ((deg % 360) + 360) % 360
}

export function degToMils(d: number): number {
  return (d * 6400) / 360
}

function trimTrailingZeros(value: string): string {
  return value.replace(/\.?0+$/, '')
}

export function formatDistance(m: number): string {
  if (m < 1000) return `${Math.round(m)} m`
  return `${trimTrailingZeros((m / 1000).toFixed(2))} km`
}

export function formatBearing(d: number): string {
  const norm = ((d % 360) + 360) % 360
  const deg = Math.round(norm) % 360
  const mils = Math.round(degToMils(norm)) % 6400
  return `${pad(deg, 3)}° / ${pad(mils, 4)} mils`
}

export function pathLength(points: GridPoint[]): number {
  let total = 0
  for (let i = 1; i < points.length; i++) {
    total += distance(points[i - 1], points[i])
  }
  return total
}

export function polygonArea(points: GridPoint[]): number {
  if (points.length < 3) return 0
  let sum = 0
  for (let i = 0; i < points.length; i++) {
    const a = points[i]
    const b = points[(i + 1) % points.length]
    sum += a.e * b.n - b.e * a.n
  }
  return Math.abs(sum) / 2
}

function formatInt(value: number): string {
  return String(Math.round(value)).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
}

export function formatArea(m2: number): string {
  if (m2 < 1e6) return `${formatInt(m2)} m²`
  return `${trimTrailingZeros((m2 / 1e6).toFixed(2))} km²`
}
