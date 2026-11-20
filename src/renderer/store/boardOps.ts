import type { Board, NodeRecord, EdgeRecord } from '@shared/model'
import { onNodesDeleted } from '@shared/threads'

/** Pure mutations over a (draft) Board. Positions of children are relative to their parent. */

export function nodeMap(b: Board): Map<string, NodeRecord> {
  return new Map(b.nodes.map((n) => [n.id, n]))
}

export function absolutePos(b: Board, id: string, map = nodeMap(b)): { x: number; y: number } {
  let n = map.get(id)
  let x = 0
  let y = 0
  const seen = new Set<string>()
  while (n && !seen.has(n.id)) {
    seen.add(n.id)
    x += n.x
    y += n.y
    n = n.parentId ? map.get(n.parentId) : undefined
  }
  return { x, y }
}

export function absoluteRect(b: Board, id: string, map = nodeMap(b)): { x: number; y: number; w: number; h: number } {
  const n = map.get(id)!
  const p = absolutePos(b, id, map)
  return { x: p.x, y: p.y, w: n.w, h: n.h }
}

export function descendants(b: Board, id: string): Set<string> {
  const out = new Set<string>()
  let frontier = [id]
  while (frontier.length) {
    const next: string[] = []
    for (const n of b.nodes) if (n.parentId && frontier.includes(n.parentId) && !out.has(n.id)) {
      out.add(n.id)
      next.push(n.id)
    }
    frontier = next
  }
  return out
}

export function maxZ(b: Board): number {
  return b.nodes.reduce((m, n) => Math.max(m, n.z), 0)
}

export function addNode(b: Board, n: NodeRecord): void {
  b.nodes.push(n)
}

export function addEdge(b: Board, e: EdgeRecord): void {
  if (e.from === e.to) return
  if (b.edges.some((x) => x.from === e.from && x.to === e.to)) return
  b.edges.push(e)
}

/** Removes nodes and their edges. Children of removed nodes move to the removed node's parent, keeping absolute position. */
export function removeNodes(b: Board, ids: string[]): void {
  const kill = new Set(ids)
  onNodesDeleted(b, ids)
  const map = nodeMap(b)
  for (const n of b.nodes) {
    if (kill.has(n.id) || !n.parentId || !kill.has(n.parentId)) continue
    const abs = absolutePos(b, n.id, map)
    let parent = map.get(n.parentId)
    while (parent && kill.has(parent.id)) parent = parent.parentId ? map.get(parent.parentId) : undefined
    if (parent) {
      const pa = absolutePos(b, parent.id, map)
      n.x = abs.x - pa.x
      n.y = abs.y - pa.y
      n.parentId = parent.id
    } else {
      n.x = abs.x
      n.y = abs.y
      delete n.parentId
    }
  }
  b.nodes = b.nodes.filter((n) => !kill.has(n.id))
  b.edges = b.edges.filter((e) => !kill.has(e.from) && !kill.has(e.to))
  if (b.frameOrder) b.frameOrder = b.frameOrder.filter((id) => !kill.has(id))
}

export function moveNodes(b: Board, moves: { id: string; x: number; y: number }[]): void {
  const map = nodeMap(b)
  for (const m of moves) {
    const n = map.get(m.id)
    if (n && !n.locked) {
      n.x = m.x
      n.y = m.y
    }
  }
}

/** Changes a node's parent keeping its absolute position. parentId undefined = board. */
export function setParent(b: Board, id: string, parentId: string | undefined): void {
  const map = nodeMap(b)
  const n = map.get(id)
  if (!n || n.parentId === parentId || id === parentId) return
  if (parentId && descendants(b, id).has(parentId)) return
  const abs = absolutePos(b, id, map)
  if (parentId) {
    const pa = absolutePos(b, parentId, map)
    n.x = abs.x - pa.x
    n.y = abs.y - pa.y
    n.parentId = parentId
  } else {
    n.x = abs.x
    n.y = abs.y
    delete n.parentId
  }
}

export function updateNodeData<D>(b: Board, id: string, fn: (d: D) => void): void {
  const n = b.nodes.find((x) => x.id === id)
  if (n) fn(n.data as D)
}

export function bringToFront(b: Board, ids: string[]): void {
  let z = maxZ(b)
  for (const n of b.nodes) if (ids.includes(n.id)) n.z = ++z
}

export function sendToBack(b: Board, ids: string[]): void {
  let z = b.nodes.reduce((m, n) => Math.min(m, n.z), 0)
  for (const n of b.nodes) if (ids.includes(n.id)) n.z = --z
}

/** Parents before children (React Flow requirement), then by z. */
export function sortForParents(nodes: NodeRecord[]): NodeRecord[] {
  const byId = new Map(nodes.map((n) => [n.id, n]))
  const depth = (n: NodeRecord): number => {
    let d = 0
    let p = n.parentId ? byId.get(n.parentId) : undefined
    const seen = new Set<string>()
    while (p && !seen.has(p.id)) {
      seen.add(p.id)
      d++
      p = p.parentId ? byId.get(p.parentId) : undefined
    }
    return d
  }
  return [...nodes].map((n) => ({ n, d: depth(n) })).sort((a, b) => a.d - b.d || a.n.z - b.n.z).map((x) => x.n)
}
