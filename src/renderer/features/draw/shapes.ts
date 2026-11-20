import type { Stroke } from '@shared/model'
import { newId } from '@shared/ids'
import { strokeShape } from './strokes'
import type { Rect } from '../../canvas/geometry'

/**
 * Pure geometry for every stroke kind. No DOM, no React: unit-tested in node.
 *
 * - `pen` / `highlighter`: perfect-freehand outline (reuses strokes.ts).
 * - `line` / `arrow`: a segment; `arrow` has a head at the end, and at the start
 *   when `arrowStart` is set.
 * - `rect`, `ellipse`, `diamond`, `triangle`, `star`, `hexagon`, `stamp`: drawn in
 *   the box between the first and last point.
 * - `polygon`: all points, closed.
 * - `callout`: a rounded rect in the box between the first two points, with its tail
 *   pointing at the last point.
 * - `text`: anchored at the first point.
 */

export interface ShapeGeometry {
  /** SVG path data for the outline (an empty string for text and stamps). */
  d: string
  /** True when `d` is a closed loop that can be filled. */
  closed: boolean
  /** Extra closed paths (arrow heads) rendered with the stroke color. */
  arrowHeads: string[]
}

const BOXED = new Set<Stroke['kind']>(['rect', 'ellipse', 'diamond', 'triangle', 'star', 'hexagon', 'callout', 'stamp'])
const POINT_BASED = new Set<Stroke['kind']>(['pen', 'highlighter', 'line', 'arrow', 'polygon'])

const f = (v: number): number => Math.round(v * 10) / 10

function isBoxed(s: Stroke): boolean {
  return BOXED.has(s.kind)
}

function isPointBased(s: Stroke): boolean {
  return POINT_BASED.has(s.kind)
}

function norm(x0: number, y0: number, x1: number, y1: number): Rect {
  return { x: Math.min(x0, x1), y: Math.min(y0, y1), w: Math.abs(x1 - x0), h: Math.abs(y1 - y0) }
}

function first(s: Stroke): [number, number] {
  const p = s.points[0]
  return [p[0], p[1]]
}

function last(s: Stroke): [number, number] {
  const p = s.points[s.points.length - 1]
  return [p[0], p[1]]
}

/** The unrotated box of a boxed shape. For callouts the tail tip is the last point. */
function boxOf(s: Stroke): Rect {
  if (s.kind === 'callout') {
    const a = first(s)
    const b = s.points.length > 1 ? ([s.points[1][0], s.points[1][1]] as [number, number]) : a
    return norm(a[0], a[1], b[0], b[1])
  }
  const a = first(s)
  const b = last(s)
  return norm(a[0], a[1], b[0], b[1])
}

function roundRectPath(x: number, y: number, w: number, h: number, r: number): string {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2))
  if (rr <= 0) return `M${f(x)} ${f(y)} h${f(w)} v${f(h)} h${f(-w)} Z`
  return (
    `M${f(x + rr)} ${f(y)} h${f(w - 2 * rr)} ` +
    `a${f(rr)} ${f(rr)} 0 0 1 ${f(rr)} ${f(rr)} v${f(h - 2 * rr)} ` +
    `a${f(rr)} ${f(rr)} 0 0 1 ${f(-rr)} ${f(rr)} h${f(-(w - 2 * rr))} ` +
    `a${f(rr)} ${f(rr)} 0 0 1 ${f(-rr)} ${f(-rr)} v${f(-(h - 2 * rr))} ` +
    `a${f(rr)} ${f(rr)} 0 0 1 ${f(rr)} ${f(-rr)} Z`
  )
}

/** Vertices of the closed polygon kinds (diamond, triangle, star, hexagon, polygon). */
function shapeVertices(s: Stroke): [number, number][] {
  const p = s.points
  if (s.kind === 'polygon') return p.map((q) => [q[0], q[1]])
  const b = boxOf(s)
  const cx = b.x + b.w / 2
  const cy = b.y + b.h / 2
  if (s.kind === 'diamond') {
    return [
      [cx, b.y],
      [b.x + b.w, cy],
      [cx, b.y + b.h],
      [b.x, cy]
    ]
  }
  if (s.kind === 'triangle') {
    return [
      [cx, b.y],
      [b.x + b.w, b.y + b.h],
      [b.x, b.y + b.h]
    ]
  }
  if (s.kind === 'hexagon') {
    return [
      [cx, b.y],
      [b.x + b.w, b.y + b.h / 4],
      [b.x + b.w, b.y + (3 * b.h) / 4],
      [cx, b.y + b.h],
      [b.x, b.y + (3 * b.h) / 4],
      [b.x, b.y + b.h / 4]
    ]
  }
  // star
  const R = Math.min(b.w, b.h) / 2
  const r = R * 0.4
  const out: [number, number][] = []
  for (let i = 0; i < 10; i++) {
    const rad = i % 2 === 0 ? R : r
    const a = -Math.PI / 2 + (i * Math.PI) / 5
    out.push([cx + Math.cos(a) * rad, cy + Math.sin(a) * rad])
  }
  return out
}

function polygonPath(verts: [number, number][]): string {
  return verts.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${f(x)} ${f(y)}`).join(' ') + ' Z'
}

function arrowHeadPath(x: number, y: number, ang: number, len: number): string {
  const a1 = ang + Math.PI * 0.85
  const a2 = ang - Math.PI * 0.85
  const bx = x + Math.cos(a1) * len
  const by = y + Math.sin(a1) * len
  const cx = x + Math.cos(a2) * len
  const cy = y + Math.sin(a2) * len
  return `M${f(bx)} ${f(by)} L${f(x)} ${f(y)} L${f(cx)} ${f(cy)} Z`
}

/** Point on the box border nearest to (tx, ty), where a callout tail starts. */
function tailStart(b: Rect, tx: number, ty: number): { x: number; y: number } {
  const cx = b.x + b.w / 2
  const cy = b.y + b.h / 2
  const dx = tx - cx
  const dy = ty - cy
  if (dx === 0 && dy === 0) return { x: cx, y: cy }
  const sx = dx === 0 ? Infinity : b.w / 2 / Math.abs(dx)
  const sy = dy === 0 ? Infinity : b.h / 2 / Math.abs(dy)
  const t = Math.min(sx, sy)
  return { x: cx + dx * t, y: cy + dy * t }
}

export function shapeGeometry(s: Stroke): ShapeGeometry {
  const p = s.points
  if (p.length === 0) return { d: '', closed: false, arrowHeads: [] }
  const [x0, y0] = p[0]
  const [x1, y1] = p[p.length - 1]

  if (s.kind === 'pen' || s.kind === 'highlighter') {
    return { d: strokeShape(s).fill ?? '', closed: true, arrowHeads: [] }
  }
  if (s.kind === 'line' || s.kind === 'arrow') {
    const d = `M${f(x0)} ${f(y0)} L${f(x1)} ${f(y1)}`
    if (s.kind === 'line') return { d, closed: false, arrowHeads: [] }
    const ang = Math.atan2(y1 - y0, x1 - x0)
    const len = Math.max(10, s.size * 3.5)
    const heads = [arrowHeadPath(x1, y1, ang, len)]
    if (s.arrowStart) heads.push(arrowHeadPath(x0, y0, ang + Math.PI, len))
    return { d, closed: false, arrowHeads: heads }
  }
  if (s.kind === 'rect') {
    const b = norm(x0, y0, x1, y1)
    const r = s.size >= 6 ? Math.min(s.size, b.w / 2, b.h / 2) : 0
    return { d: roundRectPath(b.x, b.y, b.w, b.h, r), closed: true, arrowHeads: [] }
  }
  if (s.kind === 'ellipse') {
    const b = norm(x0, y0, x1, y1)
    const rx = b.w / 2
    const ry = b.h / 2
    const cx = b.x + rx
    const cy = b.y + ry
    return {
      d: `M${f(cx - rx)} ${f(cy)} a${f(rx)} ${f(ry)} 0 1 0 ${f(rx * 2)} 0 a${f(rx)} ${f(ry)} 0 1 0 ${f(-rx * 2)} 0 Z`,
      closed: true,
      arrowHeads: []
    }
  }
  if (s.kind === 'diamond' || s.kind === 'triangle' || s.kind === 'star' || s.kind === 'hexagon' || s.kind === 'polygon') {
    return { d: polygonPath(shapeVertices(s)), closed: true, arrowHeads: [] }
  }
  if (s.kind === 'callout') {
    const b = boxOf(s)
    const r = s.size >= 6 ? Math.min(s.size, b.w / 2, b.h / 2) : 0
    const [tx, ty] = last(s)
    const t = tailStart(b, tx, ty)
    return { d: roundRectPath(b.x, b.y, b.w, b.h, r) + ` M${f(t.x)} ${f(t.y)} L${f(tx)} ${f(ty)}`, closed: true, arrowHeads: [] }
  }
  return { d: '', closed: false, arrowHeads: [] }
}

/** Rotation pivot for the SVG transform: box centre (boxed) or the text anchor. */
export function strokePivot(s: Stroke): { x: number; y: number } {
  if (s.kind === 'text') {
    const a = s.points[0]
    return { x: a ? a[0] : 0, y: a ? a[1] : 0 }
  }
  const b = boxOf(s)
  return { x: b.x + b.w / 2, y: b.y + b.h / 2 }
}

function rotatedAABB(r: Rect, rotation: number, pivot?: { x: number; y: number }): Rect {
  const cx = pivot?.x ?? r.x + r.w / 2
  const cy = pivot?.y ?? r.y + r.h / 2
  const cos = Math.cos(rotation)
  const sin = Math.sin(rotation)
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  for (const [px, py] of [
    [r.x, r.y],
    [r.x + r.w, r.y],
    [r.x + r.w, r.y + r.h],
    [r.x, r.y + r.h]
  ]) {
    const dx = px - cx
    const dy = py - cy
    const rx = cx + dx * cos - dy * sin
    const ry = cy + dx * sin + dy * cos
    x0 = Math.min(x0, rx)
    y0 = Math.min(y0, ry)
    x1 = Math.max(x1, rx)
    y1 = Math.max(y1, ry)
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }
}

/** Axis-aligned bounds of a stroke, after its stored rotation. */
export function strokeBounds(s: Stroke): Rect {
  if (s.points.length === 0) return { x: 0, y: 0, w: 0, h: 0 }
  if (s.kind === 'text') {
    const [x, y] = first(s)
    const fs = s.fontSize ?? 20
    const b: Rect = { x, y, w: Math.max(8, (s.text ?? '').length * fs * 0.6), h: fs * 1.4 }
    return s.rotation ? rotatedAABB(b, s.rotation, { x, y }) : b
  }
  if (isPointBased(s)) {
    let x0 = Infinity
    let y0 = Infinity
    let x1 = -Infinity
    let y1 = -Infinity
    for (const q of s.points) {
      x0 = Math.min(x0, q[0])
      y0 = Math.min(y0, q[1])
      x1 = Math.max(x1, q[0])
      y1 = Math.max(y1, q[1])
    }
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }
  }
  const b = boxOf(s)
  return s.rotation ? rotatedAABB(b, s.rotation) : b
}

/** Polyline of the stroke's outline (closed where the shape is closed). */
function polyline(s: Stroke): [number, number][] {
  const p = s.points
  if (p.length === 0) return []
  if (s.kind === 'pen' || s.kind === 'highlighter') return p.map((q) => [q[0], q[1]])
  if (s.kind === 'line' || s.kind === 'arrow') return [[p[0][0], p[0][1]], [p[p.length - 1][0], p[p.length - 1][1]]]
  if (s.kind === 'rect' || s.kind === 'callout') {
    const b = boxOf(s)
    return [
      [b.x, b.y],
      [b.x + b.w, b.y],
      [b.x + b.w, b.y + b.h],
      [b.x, b.y + b.h],
      [b.x, b.y]
    ]
  }
  if (s.kind === 'ellipse') {
    const b = boxOf(s)
    const cx = b.x + b.w / 2
    const cy = b.y + b.h / 2
    const rx = b.w / 2
    const ry = b.h / 2
    const out: [number, number][] = []
    for (let i = 0; i <= 32; i++) {
      const a = (i / 32) * Math.PI * 2
      out.push([cx + Math.cos(a) * rx, cy + Math.sin(a) * ry])
    }
    return out
  }
  const verts = shapeVertices(s)
  return verts.length ? [...verts, verts[0]] : []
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

function pointInPolygon(verts: [number, number][], x: number, y: number): boolean {
  let inside = false
  for (let i = 0, j = verts.length - 1; i < verts.length; j = i++) {
    const [xi, yi] = verts[i]
    const [xj, yj] = verts[j]
    const crosses = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi
    if (crosses) inside = !inside
  }
  return inside
}

function pointInShape(s: Stroke, x: number, y: number): boolean {
  if (s.kind === 'ellipse') {
    const b = boxOf(s)
    const rx = b.w / 2
    const ry = b.h / 2
    if (rx === 0 || ry === 0) return false
    const cx = b.x + rx
    const cy = b.y + ry
    return ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1
  }
  if (s.kind === 'rect' || s.kind === 'callout') {
    const b = boxOf(s)
    return x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h
  }
  const verts = shapeVertices(s)
  return verts.length >= 3 && pointInPolygon(verts, x, y)
}

function distanceToOutline(s: Stroke, x: number, y: number): number {
  const poly = polyline(s)
  let best = Infinity
  for (let i = 1; i < poly.length; i++) {
    const d = distToSegment(x, y, poly[i - 1][0], poly[i - 1][1], poly[i][0], poly[i][1])
    if (d < best) best = d
  }
  if (s.kind === 'callout' && s.points.length >= 2) {
    const b = boxOf(s)
    const [tx, ty] = last(s)
    const t = tailStart(b, tx, ty)
    const d = distToSegment(x, y, t.x, t.y, tx, ty)
    if (d < best) best = d
  }
  return best
}

/** True when (x,y) hits the stroke. Filled interiors hit when `fill` is set. */
export function hitStrokeV2(s: Stroke, x: number, y: number, tol: number): boolean {
  // Rotated boxes and text: test in the shape's own (unrotated) frame.
  if (s.rotation && !isPointBased(s)) {
    const p = strokePivot(s)
    const cos = Math.cos(-s.rotation)
    const sin = Math.sin(-s.rotation)
    const dx = x - p.x
    const dy = y - p.y
    x = p.x + dx * cos - dy * sin
    y = p.y + dx * sin + dy * cos
    s = { ...s, rotation: 0 }
  }
  if (s.kind === 'text' || s.kind === 'stamp') {
    const b = strokeBounds(s)
    return x >= b.x - tol && x <= b.x + b.w + tol && y >= b.y - tol && y <= b.y + b.h + tol
  }
  const closed = s.kind !== 'line' && s.kind !== 'arrow' && s.kind !== 'pen' && s.kind !== 'highlighter'
  if (closed && s.fill && pointInShape(s, x, y)) return true
  const r = (s.kind === 'highlighter' ? s.size * 1.5 : s.size / 2) + tol
  return distanceToOutline(s, x, y) <= r
}

export function translateStroke(s: Stroke, dx: number, dy: number): Stroke {
  return { ...s, points: s.points.map((p) => [p[0] + dx, p[1] + dy, p[2]]) }
}

export function scaleStroke(s: Stroke, from: Rect, to: Rect): Stroke {
  const sx = from.w === 0 ? 1 : to.w / from.w
  const sy = from.h === 0 ? 1 : to.h / from.h
  const k = Math.sqrt(Math.abs(sx * sy))
  const out: Stroke = {
    ...s,
    points: s.points.map((p) => [to.x + (p[0] - from.x) * sx, to.y + (p[1] - from.y) * sy, p[2]])
  }
  if (isPointBased(s)) out.size = Math.max(0.5, s.size * k)
  if (s.kind === 'text' && s.fontSize) out.fontSize = Math.max(1, s.fontSize * k)
  return out
}

/** Rotates by `angle` radians about (cx, cy). Boxed shapes store `rotation`; point-based shapes rotate their points. */
export function rotateStroke(s: Stroke, angle: number, cx: number, cy: number): Stroke {
  const rot = (p: [number, number, number]): [number, number, number] => {
    const dx = p[0] - cx
    const dy = p[1] - cy
    const cos = Math.cos(angle)
    const sin = Math.sin(angle)
    return [cx + dx * cos - dy * sin, cy + dx * sin + dy * cos, p[2]]
  }
  if (isPointBased(s)) return { ...s, points: s.points.map(rot) }
  if (s.kind === 'text') {
    return { ...s, points: s.points.map(rot), rotation: (s.rotation ?? 0) + angle }
  }
  // Boxed shape: orbit its centre about (cx, cy) and accumulate the rotation.
  const b = boxOf(s)
  const center = { x: b.x + b.w / 2, y: b.y + b.h / 2 }
  const cos = Math.cos(angle)
  const sin = Math.sin(angle)
  const dx = center.x - cx
  const dy = center.y - cy
  const nc = { x: cx + dx * cos - dy * sin, y: cy + dx * sin + dy * cos }
  const rotation = (s.rotation ?? 0) + angle
  const a: [number, number, number] = [nc.x - b.w / 2, nc.y - b.h / 2, s.points[0]?.[2] ?? 0.5]
  const c: [number, number, number] = [nc.x + b.w / 2, nc.y + b.h / 2, s.points[1]?.[2] ?? 0.5]
  if (s.kind === 'callout') {
    return { ...s, points: [a, c, rot(s.points[s.points.length - 1])], rotation }
  }
  return { ...s, points: [a, c], rotation }
}

function rectInPolygon(r: Rect, poly: [number, number][]): boolean {
  if (poly.length < 3) return false
  const corners: [number, number][] = [
    [r.x, r.y],
    [r.x + r.w, r.y],
    [r.x + r.w, r.y + r.h],
    [r.x, r.y + r.h]
  ]
  return corners.every((c) => pointInPolygon(poly, c[0], c[1]))
}

/** Ids of strokes whose whole bounding box sits inside the lasso polygon. */
export function strokesInLasso(strokes: Stroke[], lasso: [number, number][]): string[] {
  if (lasso.length < 3) return []
  return strokes.filter((s) => rectInPolygon(strokeBounds(s), lasso)).map((s) => s.id)
}

export function nodesInLasso(nodes: { id: string; x: number; y: number; w: number; h: number }[], lasso: [number, number][]): string[] {
  if (lasso.length < 3) return []
  return nodes
    .filter((n) => rectInPolygon({ x: n.x, y: n.y, w: n.w, h: n.h }, lasso))
    .map((n) => n.id)
}

function circleIntersect(a: [number, number], b: [number, number], x: number, y: number, r: number): [number, number] | null {
  const ax = a[0] - x
  const ay = a[1] - y
  const dx = b[0] - a[0]
  const dy = b[1] - a[1]
  const A = dx * dx + dy * dy
  if (A === 0) return null
  const B = 2 * (ax * dx + ay * dy)
  const C = ax * ax + ay * ay - r * r
  const disc = B * B - 4 * A * C
  if (disc < 0) return null
  const sqrtD = Math.sqrt(disc)
  let t = (-B - sqrtD) / (2 * A)
  if (t < 0 || t > 1) t = (-B + sqrtD) / (2 * A)
  if (t < 0 || t > 1) return null
  return [a[0] + t * dx, a[1] + t * dy]
}

/**
 * Splits a pen/highlighter stroke where the eraser circle (x, y, r) crosses it.
 * Returns the surviving segments ([] when fully erased) or null when untouched.
 */
export function eraseSegment(s: Stroke, x: number, y: number, r: number): Stroke[] | null {
  if (s.kind !== 'pen' && s.kind !== 'highlighter') return null
  const pts = s.points.map((p) => [p[0], p[1]] as [number, number])
  if (pts.length < 2) return null
  const inside = pts.map((p) => Math.hypot(p[0] - x, p[1] - y) <= r)
  if (!inside.some(Boolean)) return null

  const runs: Stroke[] = []
  let run: [number, number, number][] = []
  const flush = (): void => {
    if (run.length >= 1) runs.push({ ...s, id: newId(), points: run })
    run = []
  }
  for (let i = 0; i < pts.length; i++) {
    if (!inside[i]) {
      if (run.length === 0 && i > 0) {
        const ip = circleIntersect(pts[i - 1], pts[i], x, y, r)
        if (ip) run.push([ip[0], ip[1], 0.5])
      }
      run.push([pts[i][0], pts[i][1], s.points[i][2]])
    } else if (run.length > 0) {
      const ip = circleIntersect(pts[i - 1], pts[i], x, y, r)
      if (ip) run.push([ip[0], ip[1], 0.5])
      flush()
    }
  }
  flush()
  return runs
}
