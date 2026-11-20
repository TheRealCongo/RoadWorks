import type { Board, EdgeRecord, NodeRecord } from '@shared/model'
import { DEFAULT_EDGE_STYLE } from '@shared/model'
import { newId } from '@shared/ids'
import { getNodeDef } from '../nodes/registry'
import { useWorkspace, history } from '../store/workspace'
import { absolutePos, absoluteRect, addNode, bringToFront, descendants, maxZ, nodeMap, removeNodes, sendToBack, setParent } from '../store/boardOps'
import { boundsOf, rectContains, Rect } from './geometry'
import { flow, insertionPoint } from './flowApi'
import { notify } from '../store/notices'

const ws = () => useWorkspace.getState()
const cur = (): Board | null => {
  const s = ws()
  return s.currentBoardId ? s.boards[s.currentBoardId] ?? null : null
}

export function makeNode(type: string, x: number, y: number, data?: unknown, size?: { w: number; h: number }): NodeRecord {
  const def = getNodeDef(type)
  if (!def) throw new Error('Unknown node type ' + type)
  const s = size ?? def.defaultSize
  return {
    id: newId(),
    type,
    x: Math.round(x),
    y: Math.round(y),
    w: s.w,
    h: s.h,
    z: 0,
    data: data ?? def.createData(),
    dataVersion: def.dataVersion
  }
}

/** Frame (topmost, smallest) containing a board point, excluding some ids. */
export function frameAt(b: Board, x: number, y: number, exclude: Set<string>): NodeRecord | null {
  const map = nodeMap(b)
  let best: NodeRecord | null = null
  let bestArea = Infinity
  for (const n of b.nodes) {
    if (n.type !== 'frame' || exclude.has(n.id)) continue
    const r = absoluteRect(b, n.id, map)
    if (rectContains(r, x, y) && r.w * r.h < bestArea) {
      best = n
      bestArea = r.w * r.h
    }
  }
  return best
}

/** Adds nodes centred around a point; drops them into a frame under the point. Returns ids. */
export function addNodesAt(nodes: NodeRecord[], at?: { x: number; y: number }, select = true): string[] {
  const s = ws()
  const boardId = s.currentBoardId
  if (!boardId || nodes.length === 0) return []
  const p = at ?? insertionPoint()
  s.change(boardId, (b) => {
    let z = maxZ(b)
    // Lay out several nodes in a row; one node is centred on the point.
    let offsetX = 0
    const total = nodes.reduce((a, n) => a + n.w, 0) + (nodes.length - 1) * 24
    for (const n of nodes) {
      n.x = Math.round(p.x - total / 2 + offsetX)
      n.y = Math.round(p.y - n.h / 2)
      offsetX += n.w + 24
      n.z = ++z
      addNode(b, n)
      if (n.type !== 'frame') {
        const f = frameAt(b, n.x + n.w / 2, n.y + n.h / 2, new Set([n.id]))
        if (f) setParent(b, n.id, f.id)
      } else {
        b.frameOrder = [...(b.frameOrder ?? []), n.id]
      }
    }
  })
  const ids = nodes.map((n) => n.id)
  if (select) s.setSelection(ids)
  return ids
}

export function addNodeOfType(type: string, at?: { x: number; y: number }, data?: unknown): string | null {
  const n = makeNode(type, 0, 0, data)
  const [id] = addNodesAt([n], at)
  const def = getNodeDef(type)
  if (id && def && def.editable !== false && !def.heavy) ws().setEditing(id)
  return id ?? null
}

export function deleteSelection(): void {
  const s = ws()
  const b = cur()
  if (!b || s.selection.length === 0) return
  const locked = new Set(b.nodes.filter((n) => n.locked).map((n) => n.id))
  const ids = s.selection.filter((id) => !locked.has(id))
  if (ids.length === 0) return
  const portals = b.nodes.filter((n) => ids.includes(n.id) && n.type === 'board').map((n) => (n.data as { boardId: string }).boardId)
  s.change(b.id, (d) => removeNodes(d, ids))
  s.setSelection([])
  // A board whose last door was deleted goes to Archived (restorable), not into limbo.
  const all = useWorkspace.getState().boards
  for (const target of portals) {
    if (!target || !all[target] || target === s.meta?.rootBoardId) continue
    const stillLinked = Object.values(all).some((bd) => bd.nodes.some((n) => n.type === 'board' && (n.data as { boardId?: string }).boardId === target))
    if (!stillLinked) {
      useWorkspace.getState().archiveBoard(target)
      notify('info', `“${all[target].title}” moved to Archived in the sidebar.`, { label: 'Restore', run: () => useWorkspace.getState().restoreBoard(target) })
    }
  }
}

export function deleteEdges(ids: string[]): void {
  const b = cur()
  if (!b) return
  ws().change(b.id, (d) => {
    d.edges = d.edges.filter((e) => !ids.includes(e.id))
  })
}

/** Collects selected nodes plus their descendants and the edges between them. */
export function collectSelection(b: Board, ids: string[]): { nodes: NodeRecord[]; edges: EdgeRecord[] } {
  const all = new Set(ids)
  for (const id of ids) for (const d of descendants(b, id)) all.add(d)
  const map = nodeMap(b)
  const nodes = b.nodes
    .filter((n) => all.has(n.id))
    .map((n) => {
      const copy: NodeRecord = JSON.parse(JSON.stringify(n))
      if (copy.parentId && !all.has(copy.parentId)) {
        const abs = absolutePos(b, n.id, map)
        copy.x = abs.x
        copy.y = abs.y
        delete copy.parentId
      }
      return copy
    })
  const edges = b.edges.filter((e) => all.has(e.from) && all.has(e.to)).map((e) => JSON.parse(JSON.stringify(e)))
  return { nodes, edges }
}

/** Inserts copied nodes with fresh ids. dx/dy offset, or place centred at `at`. */
export function insertCopies(src: { nodes: NodeRecord[]; edges: EdgeRecord[] }, opts: { dx?: number; dy?: number; at?: { x: number; y: number } }): string[] {
  const s = ws()
  const b = cur()
  if (!b || src.nodes.length === 0) return []
  const idMap = new Map<string, string>()
  for (const n of src.nodes) idMap.set(n.id, newId())
  const roots = src.nodes.filter((n) => !n.parentId || !idMap.has(n.parentId))
  let dx = opts.dx ?? 0
  let dy = opts.dy ?? 0
  if (opts.at) {
    const bb = boundsOf(roots.map((n) => ({ x: n.x, y: n.y, w: n.w, h: n.h })))!
    dx = opts.at.x - (bb.x + bb.w / 2)
    dy = opts.at.y - (bb.y + bb.h / 2)
  }
  const newIds: string[] = []
  s.change(b.id, (d) => {
    let z = maxZ(d)
    for (const n of src.nodes) {
      const copy: NodeRecord = { ...JSON.parse(JSON.stringify(n)), id: idMap.get(n.id)!, z: ++z }
      if (n.parentId && idMap.has(n.parentId)) copy.parentId = idMap.get(n.parentId)
      else {
        delete copy.parentId
        copy.x = Math.round(n.x + dx)
        copy.y = Math.round(n.y + dy)
      }
      if (copy.type === 'board') {
        // A copied board portal points at the same board; that is intended (a second door into it).
      }
      d.nodes.push(copy)
      if (copy.type === 'frame') d.frameOrder = [...(d.frameOrder ?? []), copy.id]
      if (!copy.parentId) newIds.push(copy.id)
    }
    for (const e of src.edges) {
      d.edges.push({ ...e, id: newId(), from: idMap.get(e.from)!, to: idMap.get(e.to)! })
    }
  })
  s.setSelection(newIds)
  return newIds
}

export function duplicateSelection(): void {
  const s = ws()
  const b = cur()
  if (!b || s.selection.length === 0) return
  insertCopies(collectSelection(b, s.selection), { dx: 32, dy: 32 })
}

export function selectAll(): void {
  const b = cur()
  if (!b) return
  ws().setSelection(b.nodes.filter((n) => !n.parentId).map((n) => n.id))
}

export function nudge(dx: number, dy: number): void {
  const s = ws()
  const b = cur()
  if (!b || s.selection.length === 0) return
  s.change(
    b.id,
    (d) => {
      for (const n of d.nodes) if (s.selection.includes(n.id) && !n.locked) {
        n.x += dx
        n.y += dy
      }
    },
    'nudge'
  )
}

function selectionRects(b: Board, ids: string[]): Rect[] {
  const map = nodeMap(b)
  return ids.filter((id) => map.has(id)).map((id) => absoluteRect(b, id, map))
}

/** Wraps the selection in a new group or frame. */
export function wrapSelection(kind: 'group' | 'frame'): void {
  const s = ws()
  const b = cur()
  if (!b || s.selection.length === 0) return
  const ids = s.selection.filter((id) => {
    const n = b.nodes.find((x) => x.id === id)
    return n && !s.selection.includes(n.parentId ?? '')
  })
  const bb = boundsOf(selectionRects(b, ids))
  if (!bb) return
  const pad = kind === 'frame' ? 40 : 16
  const top = kind === 'frame' ? 56 : 16
  const wrapper = makeNode(kind, bb.x - pad, bb.y - top, undefined, { w: bb.w + pad * 2, h: bb.h + top + pad })
  s.change(b.id, (d) => {
    // Put the wrapper where the first selected node lived (same parent), behind its children.
    const first = d.nodes.find((n) => n.id === ids[0])
    wrapper.z = Math.min(...d.nodes.filter((n) => ids.includes(n.id)).map((n) => n.z)) - 1
    d.nodes.push(wrapper)
    if (first?.parentId) setParent(d, wrapper.id, first.parentId)
    for (const id of ids) setParent(d, id, wrapper.id)
    if (kind === 'frame') d.frameOrder = [...(d.frameOrder ?? []), wrapper.id]
  })
  s.setSelection([wrapper.id])
}

export function ungroupSelection(): void {
  const s = ws()
  const b = cur()
  if (!b) return
  const groups = s.selection.filter((id) => b.nodes.find((n) => n.id === id)?.type === 'group')
  if (groups.length === 0) return
  const children = b.nodes.filter((n) => n.parentId && groups.includes(n.parentId)).map((n) => n.id)
  s.change(b.id, (d) => removeNodes(d, groups))
  s.setSelection(children)
}

export function zOrder(dir: 'front' | 'back'): void {
  const s = ws()
  const b = cur()
  if (!b || s.selection.length === 0) return
  s.change(b.id, (d) => (dir === 'front' ? bringToFront(d, s.selection) : sendToBack(d, s.selection)))
}

export function toggleLock(): void {
  const s = ws()
  const b = cur()
  if (!b || s.selection.length === 0) return
  const anyUnlocked = b.nodes.some((n) => s.selection.includes(n.id) && !n.locked)
  s.change(b.id, (d) => {
    for (const n of d.nodes) if (s.selection.includes(n.id)) {
      if (anyUnlocked) n.locked = true
      else delete n.locked
    }
  })
}

export function setColor(color: string | undefined): void {
  const s = ws()
  const b = cur()
  if (!b || s.selection.length === 0) return
  s.change(b.id, (d) => {
    for (const n of d.nodes) if (s.selection.includes(n.id)) {
      if (color) n.color = color
      else delete n.color
    }
  })
}

export function connect(from: string, to: string): void {
  const b = cur()
  if (!b || from === to) return
  ws().change(b.id, (d) => {
    if (d.edges.some((e) => (e.from === from && e.to === to) || (e.from === to && e.to === from))) return
    d.edges.push({ id: newId(), from, to, style: { ...DEFAULT_EDGE_STYLE } })
  })
}

export function updateEdge(id: string, fn: (e: EdgeRecord) => void, mergeKey?: string): void {
  const b = cur()
  if (!b) return
  ws().change(
    b.id,
    (d) => {
      const e = d.edges.find((x) => x.id === id)
      if (e) fn(e)
    },
    mergeKey
  )
}

export function fitAll(): void {
  void flow()?.fitView({ padding: 0.15, duration: 300, maxZoom: 1.5 })
}

export function fitSelection(): void {
  const s = ws()
  if (s.selection.length === 0) return fitAll()
  void flow()?.fitView({ nodes: s.selection.map((id) => ({ id })), padding: 0.25, duration: 300, maxZoom: 2 })
}

export function zoomBy(f: number): void {
  const fl = flow()
  if (!fl) return
  if (f > 1) void fl.zoomIn({ duration: 150 })
  else void fl.zoomOut({ duration: 150 })
}

export function zoomTo(z: number): void {
  void flow()?.zoomTo(z, { duration: 150 })
}

/** Creates a nested board and a portal node to it. */
export function addBoardPortal(title = 'New board', at?: { x: number; y: number }): string | null {
  const s = ws()
  const parent = s.currentBoardId
  if (!parent) return null
  const child = s.createBoard(parent, title)
  const id = addNodeOfType('board', at, { boardId: child.id })
  return id
}

export function openNode(n: NodeRecord): void {
  const def = getNodeDef(n.type)
  if (!def) return
  if (n.type === 'board') {
    const target = (n.data as { boardId?: string }).boardId
    const s = ws()
    if (target && s.boards[target]) {
      if (s.meta?.archived.includes(target)) s.restoreBoard(target)
      s.navigate(target)
    }
    else notify('warn', 'That board no longer exists.')
    return
  }
  if (def.FocusEditor) ws().setFocus(n.id)
  else if (def.editable !== false) ws().setEditing(n.id)
}

export function canUndo(): boolean {
  const id = ws().currentBoardId
  return !!id && history.canUndo(id)
}
