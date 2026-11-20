export interface Rect {
  x: number
  y: number
  w: number
  h: number
}

export interface GuideLine {
  /** vertical line at x, or horizontal line at y */
  x?: number
  y?: number
  from: number
  to: number
}

/**
 * Snaps a moving rect to the edges/centers of other rects.
 * Returns the offset to apply and the guide lines to draw (flow coordinates).
 */
export function computeGuides(moving: Rect, others: Rect[], threshold: number): { dx: number; dy: number; lines: GuideLine[] } {
  const mx = [moving.x, moving.x + moving.w / 2, moving.x + moving.w]
  const my = [moving.y, moving.y + moving.h / 2, moving.y + moving.h]
  let bestX: { d: number; delta: number; at: number; r: Rect } | null = null
  let bestY: { d: number; delta: number; at: number; r: Rect } | null = null
  for (const r of others) {
    const ox = [r.x, r.x + r.w / 2, r.x + r.w]
    const oy = [r.y, r.y + r.h / 2, r.y + r.h]
    for (const a of mx)
      for (const b of ox) {
        const d = Math.abs(a - b)
        if (d <= threshold && (!bestX || d < bestX.d)) bestX = { d, delta: b - a, at: b, r }
      }
    for (const a of my)
      for (const b of oy) {
        const d = Math.abs(a - b)
        if (d <= threshold && (!bestY || d < bestY.d)) bestY = { d, delta: b - a, at: b, r }
      }
  }
  const lines: GuideLine[] = []
  const dx = bestX ? bestX.delta : 0
  const dy = bestY ? bestY.delta : 0
  if (bestX) {
    const top = Math.min(moving.y + dy, bestX.r.y)
    const bottom = Math.max(moving.y + dy + moving.h, bestX.r.y + bestX.r.h)
    lines.push({ x: bestX.at, from: top - 16, to: bottom + 16 })
  }
  if (bestY) {
    const left = Math.min(moving.x + dx, bestY.r.x)
    const right = Math.max(moving.x + dx + moving.w, bestY.r.x + bestY.r.w)
    lines.push({ y: bestY.at, from: left - 16, to: right + 16 })
  }
  return { dx, dy, lines }
}

export function rectContains(r: Rect, x: number, y: number): boolean {
  return x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h
}

export function boundsOf(rects: Rect[]): Rect | null {
  if (rects.length === 0) return null
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  for (const r of rects) {
    x0 = Math.min(x0, r.x)
    y0 = Math.min(y0, r.y)
    x1 = Math.max(x1, r.x + r.w)
    y1 = Math.max(y1, r.y + r.h)
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }
}

/** Point where the segment from rect center toward (tx,ty) leaves the rect. */
export function rectBorderPoint(r: Rect, tx: number, ty: number): { x: number; y: number } {
  const cx = r.x + r.w / 2
  const cy = r.y + r.h / 2
  const dx = tx - cx
  const dy = ty - cy
  if (dx === 0 && dy === 0) return { x: cx, y: cy }
  const sx = dx === 0 ? Infinity : r.w / 2 / Math.abs(dx)
  const sy = dy === 0 ? Infinity : r.h / 2 / Math.abs(dy)
  const s = Math.min(sx, sy)
  return { x: cx + dx * s, y: cy + dy * s }
}
