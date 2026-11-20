import dagre from '@dagrejs/dagre'

/**
 * Pure layout algorithms for arranging, aligning, distributing and tidying nodes.
 * No DOM access: the MCP and the hub server use these too.
 * Positions are always returned in the same coordinate space as the input items
 * (children of a frame stay frame-relative).
 */

export interface ArrangeItem {
  id: string
  x: number
  y: number
  w: number
  h: number
  type: string
  color?: string
  title?: string
  tags?: string[]
  done?: boolean
  due?: string
  priority?: number
  locked?: boolean
}

export type SortKey = 'type' | 'color' | 'tag' | 'status' | 'due' | 'priority' | 'title'

export interface ArrangeOptions {
  mode: 'grid' | 'row' | 'column' | 'pack' | 'flow' | 'sort'
  sortBy?: SortKey
  direction?: 'LR' | 'TB'
  /** Spacing between items; defaults to 24. */
  gap?: number
  groupFrames?: boolean
  origin?: { x: number; y: number }
}

export interface ArrangeResult {
  positions: Record<string, { x: number; y: number }>
  groups?: { label: string; ids: string[]; rect: { x: number; y: number; w: number; h: number } }[]
}

export type AlignHow = 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom'

const DEFAULT_GAP = 24
const GROUP_PAD = 32
const GROUP_TOP = 40
const GROUP_STACK = 4

function median(nums: number[]): number {
  if (nums.length === 0) return 0
  const s = [...nums].sort((a, b) => a - b)
  const m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

function boundsOf(items: ArrangeItem[]): { x: number; y: number; w: number; h: number } {
  if (items.length === 0) return { x: 0, y: 0, w: 0, h: 0 }
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  for (const it of items) {
    x0 = Math.min(x0, it.x)
    y0 = Math.min(y0, it.y)
    x1 = Math.max(x1, it.x + it.w)
    y1 = Math.max(y1, it.y + it.h)
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }
}

/** Reading order: sort by row (y within half the median height), then x. */
function readingOrder(items: ArrangeItem[]): ArrangeItem[] {
  if (items.length < 2) return [...items]
  const thr = median(items.map((i) => i.h)) / 2
  const sorted = [...items].sort((a, b) => a.y - b.y || a.x - b.x)
  const rows: ArrangeItem[][] = []
  let row: ArrangeItem[] = [sorted[0]]
  let rowTop = sorted[0].y
  for (const it of sorted.slice(1)) {
    if (it.y - rowTop <= thr) row.push(it)
    else {
      rows.push(row)
      row = [it]
      rowTop = it.y
    }
  }
  rows.push(row)
  return rows.flatMap((r) => r.sort((a, b) => a.x - b.x))
}

/** Equal-cell grid of the given (already ordered) items. */
function gridOrdered(ordered: ArrangeItem[], origin: { x: number; y: number }, gap: number): Record<string, { x: number; y: number }> {
  const positions: Record<string, { x: number; y: number }> = {}
  const n = ordered.length
  if (n === 0) return positions
  const cw = Math.max(...ordered.map((i) => i.w))
  const ch = Math.max(...ordered.map((i) => i.h))
  const cols = Math.max(1, Math.ceil(Math.sqrt(n * 1.6)))
  ordered.forEach((it, idx) => {
    const col = idx % cols
    const row = Math.floor(idx / cols)
    positions[it.id] = {
      x: Math.round(origin.x + col * (cw + gap) + (cw - it.w) / 2),
      y: Math.round(origin.y + row * (ch + gap) + (ch - it.h) / 2)
    }
  })
  return positions
}

function line(items: ArrangeItem[], origin: { x: number; y: number }, gap: number, kind: 'row' | 'column'): Record<string, { x: number; y: number }> {
  const positions: Record<string, { x: number; y: number }> = {}
  let x = origin.x
  let y = origin.y
  for (const it of readingOrder(items)) {
    positions[it.id] = { x: Math.round(x), y: Math.round(y) }
    if (kind === 'row') x += it.w + gap
    else y += it.h + gap
  }
  return positions
}

function pack(items: ArrangeItem[], origin: { x: number; y: number }, gap: number): Record<string, { x: number; y: number }> {
  const positions: Record<string, { x: number; y: number }> = {}
  if (items.length === 0) return positions
  const ordered = [...items].sort((a, b) => b.h - a.h || b.w - a.w || a.id.localeCompare(b.id))
  const totalArea = items.reduce((s, i) => s + i.w * i.h, 0)
  const shelfW = Math.max(Math.max(...items.map((i) => i.w)), Math.sqrt(totalArea) * 1.3)
  let x = 0
  let y = 0
  let shelfH = 0
  for (const it of ordered) {
    if (x > 0 && x + it.w > shelfW) {
      y += shelfH + gap
      x = 0
      shelfH = 0
    }
    positions[it.id] = { x: Math.round(origin.x + x), y: Math.round(origin.y + y) }
    x += it.w + gap
    shelfH = Math.max(shelfH, it.h)
  }
  return positions
}

function flowLayout(items: ArrangeItem[], edges: { from: string; to: string }[], origin: { x: number; y: number }, gap: number, direction?: 'LR' | 'TB'): Record<string, { x: number; y: number }> {
  const positions: Record<string, { x: number; y: number }> = {}
  if (items.length === 0) return positions
  const idSet = new Set(items.map((i) => i.id))
  const es = edges.filter((e) => idSet.has(e.from) && idSet.has(e.to) && e.from !== e.to)
  const connected = new Set<string>()
  for (const e of es) {
    connected.add(e.from)
    connected.add(e.to)
  }
  const connectedItems = items.filter((i) => connected.has(i.id))
  const unconnectedItems = items.filter((i) => !connected.has(i.id))

  if (connectedItems.length > 0) {
    const g = new dagre.graphlib.Graph({ directed: true, multigraph: false })
    g.setGraph({ rankdir: direction === 'TB' ? 'TB' : 'LR', nodesep: gap, ranksep: gap })
    g.setDefaultEdgeLabel(() => ({}))
    for (const it of connectedItems) g.setNode(it.id, { width: it.w, height: it.h })
    for (const e of es) g.setEdge(e.from, e.to)
    dagre.layout(g)

    let minX = Infinity
    let minY = Infinity
    let maxBottom = -Infinity
    for (const it of connectedItems) {
      const p = g.node(it.id)
      const x = p.x - it.w / 2
      const y = p.y - it.h / 2
      minX = Math.min(minX, x)
      minY = Math.min(minY, y)
      maxBottom = Math.max(maxBottom, y + it.h)
    }
    for (const it of connectedItems) {
      const p = g.node(it.id)
      positions[it.id] = {
        x: Math.round(origin.x + (p.x - it.w / 2) - minX),
        y: Math.round(origin.y + (p.y - it.h / 2) - minY)
      }
    }
    if (unconnectedItems.length > 0) {
      const below = { x: origin.x, y: origin.y + Math.round(maxBottom - minY) + gap }
      Object.assign(positions, gridOrdered(readingOrder(unconnectedItems), below, gap))
    }
  } else {
    Object.assign(positions, gridOrdered(readingOrder(items), origin, gap))
  }
  return positions
}

function tie(a: ArrangeItem, b: ArrangeItem): number {
  return a.id.localeCompare(b.id)
}

function dueKey(due?: string): number {
  if (!due) return Number.POSITIVE_INFINITY
  const t = Date.parse(due)
  return Number.isNaN(t) ? Number.POSITIVE_INFINITY : t
}

function hueOf(color?: string): number | null {
  if (!color) return null
  let hex = color.trim().replace(/^#/, '')
  if (hex.length === 3) hex = hex[0] + hex[0] + hex[1] + hex[1] + hex[2] + hex[2]
  if (!/^[0-9a-fA-F]{6}$/.test(hex)) return null
  const r = parseInt(hex.slice(0, 2), 16) / 255
  const g = parseInt(hex.slice(2, 4), 16) / 255
  const b = parseInt(hex.slice(4, 6), 16) / 255
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const d = max - min
  if (d < 1e-6) return 0
  let h: number
  if (max === r) h = ((g - b) / d) % 6
  else if (max === g) h = (b - r) / d + 2
  else h = (r - g) / d + 4
  h *= 60
  if (h < 0) h += 360
  return h
}

function compareBy(a: ArrangeItem, b: ArrangeItem, key: SortKey): number {
  switch (key) {
    case 'type':
      return a.type.localeCompare(b.type) || tie(a, b)
    case 'color': {
      const ha = hueOf(a.color)
      const hb = hueOf(b.color)
      if (ha === null && hb === null) return tie(a, b)
      if (ha === null) return 1
      if (hb === null) return -1
      return ha - hb || tie(a, b)
    }
    case 'tag': {
      const ta = a.tags?.[0] ?? null
      const tb = b.tags?.[0] ?? null
      if (ta === null && tb === null) return tie(a, b)
      if (ta === null) return 1
      if (tb === null) return -1
      return ta.localeCompare(tb) || tie(a, b)
    }
    case 'status':
      return (a.done ? 1 : 0) - (b.done ? 1 : 0) || tie(a, b)
    case 'due':
      return dueKey(a.due) - dueKey(b.due) || tie(a, b)
    case 'priority':
      return (b.priority ?? 0) - (a.priority ?? 0) || tie(a, b)
    case 'title': {
      const ta = (a.title ?? '').trim().toLowerCase()
      const tb = (b.title ?? '').trim().toLowerCase()
      return ta.localeCompare(tb, undefined, { numeric: true, sensitivity: 'base' }) || tie(a, b)
    }
  }
}

function sortItems(items: ArrangeItem[], key: SortKey): ArrangeItem[] {
  return [...items].sort((a, b) => compareBy(a, b, key))
}

function capitalize(s: string): string {
  return s ? s[0].toUpperCase() + s.slice(1) : s
}

function groupKey(it: ArrangeItem, key: SortKey): string {
  switch (key) {
    case 'status':
      return it.done ? 'done' : 'open'
    case 'type':
      return it.type
    case 'tag':
      return it.tags?.[0] ?? ''
    case 'color':
      return it.color ?? ''
    default:
      return ''
  }
}

function groupLabel(it: ArrangeItem, key: SortKey): string {
  switch (key) {
    case 'status':
      return it.done ? 'Done' : 'Open'
    case 'type':
      return capitalize(it.type)
    case 'tag':
      return it.tags?.[0] ?? 'Untagged'
    case 'color':
      return it.color ?? 'No color'
    default:
      return ''
  }
}

interface GroupAcc {
  key: string
  label: string
  items: ArrangeItem[]
}

function sortGrouped(
  sorted: ArrangeItem[],
  key: SortKey,
  origin: { x: number; y: number },
  gap: number
): { positions: Record<string, { x: number; y: number }>; groups: NonNullable<ArrangeResult['groups']> } {
  const positions: Record<string, { x: number; y: number }> = {}
  const groups: NonNullable<ArrangeResult['groups']> = []
  const acc: GroupAcc[] = []
  for (const it of sorted) {
    const k = groupKey(it, key)
    const last = acc[acc.length - 1]
    if (last && last.key === k) last.items.push(it)
    else acc.push({ key: k, label: groupLabel(it, key), items: [it] })
  }

  let stackX = 0
  let stackY = 0
  let stackW = 0
  acc.forEach((grp, gi) => {
    const local = gridOrdered(grp.items, { x: 0, y: 0 }, gap)
    const bb = boundsOf(grp.items.map((it) => ({ ...it, x: local[it.id].x, y: local[it.id].y })))
    for (const it of grp.items) {
      const p = local[it.id]
      positions[it.id] = {
        x: Math.round(origin.x + stackX + p.x - bb.x),
        y: Math.round(origin.y + stackY + p.y - bb.y)
      }
    }
    groups.push({
      label: grp.label,
      ids: grp.items.map((it) => it.id),
      rect: {
        x: origin.x + stackX - GROUP_PAD,
        y: origin.y + stackY - GROUP_TOP,
        w: bb.w + GROUP_PAD * 2,
        h: bb.h + GROUP_TOP + GROUP_PAD
      }
    })
    stackY += bb.h + GROUP_TOP + GROUP_PAD + gap
    stackW = Math.max(stackW, bb.w + GROUP_PAD * 2)
    if ((gi + 1) % GROUP_STACK === 0) {
      stackX += stackW + gap
      stackY = 0
      stackW = 0
    }
  })
  return { positions, groups }
}

export function arrange(items: ArrangeItem[], edges: { from: string; to: string }[], opts: ArrangeOptions): ArrangeResult {
  const gap = opts.gap ?? DEFAULT_GAP
  const movable = items.filter((i) => !i.locked)
  const bb = boundsOf(movable)
  const origin = opts.origin ?? { x: bb.x, y: bb.y }
  const positions: Record<string, { x: number; y: number }> = {}
  const result: ArrangeResult = { positions }

  switch (opts.mode) {
    case 'grid':
      Object.assign(positions, gridOrdered(readingOrder(movable), origin, gap))
      break
    case 'row':
      Object.assign(positions, line(movable, origin, gap, 'row'))
      break
    case 'column':
      Object.assign(positions, line(movable, origin, gap, 'column'))
      break
    case 'pack':
      Object.assign(positions, pack(movable, origin, gap))
      break
    case 'flow':
      Object.assign(positions, flowLayout(movable, edges, origin, gap, opts.direction))
      break
    case 'sort': {
      const key = opts.sortBy ?? 'title'
      const sorted = sortItems(movable, key)
      if (opts.groupFrames) {
        const g = sortGrouped(sorted, key, origin, gap)
        Object.assign(positions, g.positions)
        result.groups = g.groups
      } else {
        Object.assign(positions, gridOrdered(sorted, origin, gap))
      }
      break
    }
  }
  return result
}

export function align(items: ArrangeItem[], how: AlignHow): Record<string, { x: number; y: number }> {
  const movable = items.filter((i) => !i.locked)
  const positions: Record<string, { x: number; y: number }> = {}
  if (movable.length === 0) return positions
  const bb = boundsOf(movable)
  for (const it of movable) {
    switch (how) {
      case 'left':
        positions[it.id] = { x: Math.round(bb.x), y: it.y }
        break
      case 'center':
        positions[it.id] = { x: Math.round(bb.x + (bb.w - it.w) / 2), y: it.y }
        break
      case 'right':
        positions[it.id] = { x: Math.round(bb.x + bb.w - it.w), y: it.y }
        break
      case 'top':
        positions[it.id] = { x: it.x, y: Math.round(bb.y) }
        break
      case 'middle':
        positions[it.id] = { x: it.x, y: Math.round(bb.y + (bb.h - it.h) / 2) }
        break
      case 'bottom':
        positions[it.id] = { x: it.x, y: Math.round(bb.y + bb.h - it.h) }
        break
    }
  }
  return positions
}

export function distribute(items: ArrangeItem[], axis: 'h' | 'v'): Record<string, { x: number; y: number }> {
  const movable = items.filter((i) => !i.locked)
  const positions: Record<string, { x: number; y: number }> = {}
  if (movable.length < 2) return positions
  const sorted = [...movable].sort((a, b) => (axis === 'h' ? a.x - b.x : a.y - b.y) || tie(a, b))
  if (axis === 'h') {
    const start = sorted[0].x
    const end = sorted.reduce((m, it) => Math.max(m, it.x + it.w), -Infinity)
    const total = sorted.reduce((s, it) => s + it.w, 0)
    const gap = (end - start - total) / (sorted.length - 1)
    let cursor = start
    for (const it of sorted) {
      positions[it.id] = { x: Math.round(cursor), y: it.y }
      cursor += it.w + gap
    }
  } else {
    const start = sorted[0].y
    const end = sorted.reduce((m, it) => Math.max(m, it.y + it.h), -Infinity)
    const total = sorted.reduce((s, it) => s + it.h, 0)
    const gap = (end - start - total) / (sorted.length - 1)
    let cursor = start
    for (const it of sorted) {
      positions[it.id] = { x: it.x, y: Math.round(cursor) }
      cursor += it.h + gap
    }
  }
  return positions
}

function edgeReps(values: number[], threshold: number): Map<number, number> {
  const uniq = [...new Set(values)].sort((a, b) => a - b)
  const count = new Map<number, number>()
  for (const v of values) count.set(v, (count.get(v) ?? 0) + 1)
  const clusters: number[][] = []
  for (const v of uniq) {
    const last = clusters[clusters.length - 1]
    if (!last || v - last[last.length - 1] > threshold) clusters.push([v])
    else last.push(v)
  }
  const reps = new Map<number, number>()
  for (const cl of clusters) {
    if (cl.length === 1) {
      reps.set(cl[0], cl[0])
      continue
    }
    let best = -1
    for (const v of cl) best = Math.max(best, count.get(v) ?? 0)
    const tied = cl.filter((v) => (count.get(v) ?? 0) === best)
    const mean = tied.reduce((a, b) => a + b, 0) / tied.length
    tied.sort((a, b) => Math.abs(a - mean) - Math.abs(b - mean) || a - b)
    const rep = tied[0]
    for (const v of cl) reps.set(v, rep)
  }
  return reps
}

function firstDelta(edges: number[], reps: Map<number, number>): number {
  for (const e of edges) {
    const r = reps.get(e)
    if (r !== undefined && r !== e) return r - e
  }
  return 0
}

function equalizeGaps(items: ArrangeItem[], cur: Map<string, { x: number; y: number }>, threshold: number, axis: 'h' | 'v'): void {
  const lines: ArrangeItem[][] = []
  if (axis === 'h') {
    const thr = median(items.map((i) => i.h)) / 2
    const sorted = [...items].sort((a, b) => cur.get(a.id)!.y - cur.get(b.id)!.y)
    for (const it of sorted) {
      const last = lines[lines.length - 1]
      if (!last || cur.get(it.id)!.y - cur.get(last[0].id)!.y > thr) lines.push([it])
      else last.push(it)
    }
  } else {
    const thr = median(items.map((i) => i.w)) / 2
    const sorted = [...items].sort((a, b) => cur.get(a.id)!.x - cur.get(b.id)!.x)
    for (const it of sorted) {
      const last = lines[lines.length - 1]
      if (!last || cur.get(it.id)!.x - cur.get(last[0].id)!.x > thr) lines.push([it])
      else last.push(it)
    }
  }
  for (const line of lines) {
    line.sort((a, b) => (axis === 'h' ? cur.get(a.id)!.x - cur.get(b.id)!.x : cur.get(a.id)!.y - cur.get(b.id)!.y))
    if (line.length < 3) continue
    const gaps: number[] = []
    for (let i = 0; i < line.length - 1; i++) {
      const a = cur.get(line[i].id)!
      const b = cur.get(line[i + 1].id)!
      gaps.push(axis === 'h' ? b.x - (a.x + line[i].w) : b.y - (a.y + line[i].h))
    }
    let i = 0
    while (i < gaps.length - 1) {
      let j = i
      while (j + 1 < gaps.length && Math.abs(gaps[j + 1] - gaps[j]) <= threshold) j++
      if (j > i) {
        const avg = gaps.slice(i, j + 1).reduce((a, b) => a + b, 0) / (j - i + 1)
        const g = Math.round(avg)
        for (let k = i; k <= j; k++) {
          const a = cur.get(line[k].id)!
          const b = cur.get(line[k + 1].id)!
          if (axis === 'h') b.x = a.x + line[k].w + g
          else b.y = a.y + line[k].h + g
        }
      }
      i = j + 1
    }
  }
}

export function tidy(items: ArrangeItem[], threshold = 12): Record<string, { x: number; y: number }> {
  const movable = items.filter((i) => !i.locked)
  if (movable.length === 0) return {}
  const cur = new Map<string, { x: number; y: number }>()
  for (const it of movable) cur.set(it.id, { x: it.x, y: it.y })

  const xReps = edgeReps(movable.flatMap((it) => [it.x, it.x + it.w / 2, it.x + it.w]), threshold)
  const yReps = edgeReps(movable.flatMap((it) => [it.y, it.y + it.h / 2, it.y + it.h]), threshold)
  for (const it of movable) {
    const p = cur.get(it.id)!
    const dx = firstDelta([p.x, p.x + it.w / 2, p.x + it.w], xReps)
    const dy = firstDelta([p.y, p.y + it.h / 2, p.y + it.h], yReps)
    if (dx) p.x += dx
    if (dy) p.y += dy
  }

  equalizeGaps(movable, cur, threshold, 'h')
  equalizeGaps(movable, cur, threshold, 'v')

  const out: Record<string, { x: number; y: number }> = {}
  for (const it of movable) {
    const p = cur.get(it.id)!
    const nx = Math.round(p.x)
    const ny = Math.round(p.y)
    if (nx !== it.x || ny !== it.y) out[it.id] = { x: nx, y: ny }
  }
  return out
}
