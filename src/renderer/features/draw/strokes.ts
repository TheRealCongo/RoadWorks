import { getStroke } from 'perfect-freehand'
import type { Stroke } from '@shared/model'

function outlineToPath(pts: number[][]): string {
  if (pts.length < 2) return ''
  const d: (string | number)[] = ['M', pts[0][0].toFixed(1), pts[0][1].toFixed(1), 'Q']
  for (let i = 0; i < pts.length; i++) {
    const [x0, y0] = pts[i]
    const [x1, y1] = pts[(i + 1) % pts.length]
    d.push(x0.toFixed(1), y0.toFixed(1), ((x0 + x1) / 2).toFixed(1), ((y0 + y1) / 2).toFixed(1))
  }
  d.push('Z')
  return d.join(' ')
}

export interface StrokeShape {
  /** filled outline path (pen/highlighter) */
  fill?: string
  /** stroked path (shapes) */
  line?: string
  arrowHead?: string
}

export function strokeShape(s: Stroke): StrokeShape {
  const p = s.points
  if (p.length === 0) return {}
  if (s.kind === 'pen' || s.kind === 'highlighter') {
    const hl = s.kind === 'highlighter'
    const outline = getStroke(p, {
      size: hl ? s.size * 3 : s.size,
      thinning: hl ? 0 : 0.55,
      smoothing: 0.5,
      streamline: 0.45,
      simulatePressure: p.every((q) => q[2] === 0.5),
      last: true
    })
    return { fill: outlineToPath(outline) }
  }
  const [x0, y0] = p[0]
  const [x1, y1] = p[p.length - 1]
  if (s.kind === 'line') return { line: `M${x0} ${y0} L${x1} ${y1}` }
  if (s.kind === 'arrow') {
    const ang = Math.atan2(y1 - y0, x1 - x0)
    const len = Math.max(10, s.size * 3.5)
    const a1 = ang + Math.PI * 0.85
    const a2 = ang - Math.PI * 0.85
    return {
      line: `M${x0} ${y0} L${x1} ${y1}`,
      arrowHead: `M${x1 + Math.cos(a1) * len} ${y1 + Math.sin(a1) * len} L${x1} ${y1} L${x1 + Math.cos(a2) * len} ${y1 + Math.sin(a2) * len}`
    }
  }
  const x = Math.min(x0, x1)
  const y = Math.min(y0, y1)
  const w = Math.abs(x1 - x0)
  const h = Math.abs(y1 - y0)
  if (s.kind === 'rect') return { line: `M${x} ${y} h${w} v${h} h${-w} Z` }
  // ellipse
  const rx = w / 2
  const ry = h / 2
  const cx = x + rx
  const cy = y + ry
  return { line: `M${cx - rx} ${cy} a${rx} ${ry} 0 1 0 ${rx * 2} 0 a${rx} ${ry} 0 1 0 ${-rx * 2} 0` }
}

function distToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax
  const dy = by - ay
  const len2 = dx * dx + dy * dy
  let t = len2 === 0 ? 0 : ((px - ax) * dx + (py - ay) * dy) / len2
  t = Math.max(0, Math.min(1, t))
  const cx = ax + t * dx
  const cy = ay + t * dy
  return Math.hypot(px - cx, py - cy)
}

/** Polyline used for hit testing a stroke. */
export function strokePolyline(s: Stroke): [number, number][] {
  const p = s.points
  if (s.kind === 'pen' || s.kind === 'highlighter') return p.map((q) => [q[0], q[1]])
  const [x0, y0] = p[0]
  const [x1, y1] = p[p.length - 1]
  if (s.kind === 'line' || s.kind === 'arrow') return [[x0, y0], [x1, y1]]
  if (s.kind === 'rect') return [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]
  const cx = (x0 + x1) / 2
  const cy = (y0 + y1) / 2
  const rx = Math.abs(x1 - x0) / 2
  const ry = Math.abs(y1 - y0) / 2
  const out: [number, number][] = []
  for (let i = 0; i <= 32; i++) {
    const a = (i / 32) * Math.PI * 2
    out.push([cx + Math.cos(a) * rx, cy + Math.sin(a) * ry])
  }
  return out
}

/** True when (x,y) is within the stroke's width (plus tolerance) of its line. */
export function hitStroke(s: Stroke, x: number, y: number, tolerance: number): boolean {
  const poly = strokePolyline(s)
  const r = (s.kind === 'highlighter' ? s.size * 1.5 : s.size / 2) + tolerance
  if (poly.length === 1) return Math.hypot(poly[0][0] - x, poly[0][1] - y) <= r
  for (let i = 1; i < poly.length; i++) {
    if (distToSegment(x, y, poly[i - 1][0], poly[i - 1][1], poly[i][0], poly[i][1]) <= r) return true
  }
  return false
}
