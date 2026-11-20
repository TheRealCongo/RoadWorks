import type { Edge, Node } from '@xyflow/react'
import { MarkerType } from '@xyflow/react'
import type { Board, EdgeRecord, NodeRecord } from '@shared/model'
import { sortForParents } from '../store/boardOps'

export type RFNodeData = { rec: NodeRecord; boardId: string; dim: boolean }
export type RFNode = Node<RFNodeData, 'shell'>
export type RFEdgeData = { rec: EdgeRecord }
export type RFEdge = Edge<RFEdgeData, 'floating'>

const nodeCache = new WeakMap<NodeRecord, { key: string; node: RFNode }>()
const edgeCache = new WeakMap<EdgeRecord, { key: string; edge: RFEdge }>()

const FRAME_Z = -1000

/** Converts board nodes to React Flow nodes, reusing objects when nothing changed. */
export function toRFNodes(b: Board, selection: string[], matches: Set<string> | null): RFNode[] {
  const sel = new Set(selection)
  return sortForParents(b.nodes).map((rec) => {
    const selected = sel.has(rec.id)
    const dim = matches !== null && !matches.has(rec.id)
    const key = `${selected}|${dim}|${b.id}`
    const hit = nodeCache.get(rec)
    if (hit && hit.key === key) return hit.node
    const isFrame = rec.type === 'frame' || rec.type === 'group'
    const node: RFNode = {
      id: rec.id,
      type: 'shell',
      position: { x: rec.x, y: rec.y },
      width: rec.w,
      height: rec.h,
      data: { rec, boardId: b.id, dim },
      selected,
      draggable: !rec.locked,
      zIndex: isFrame ? FRAME_Z + rec.z : rec.z,
      className: isFrame ? 'pb-rf-frame' : undefined
    }
    if (rec.parentId) node.parentId = rec.parentId
    nodeCache.set(rec, { key, node })
    return node
  })
}

export function toRFEdges(b: Board, selectedEdges: Set<string>): RFEdge[] {
  return b.edges.map((rec) => {
    const selected = selectedEdges.has(rec.id)
    const key = `${selected}`
    const hit = edgeCache.get(rec)
    if (hit && hit.key === key) return hit.edge
    const color = rec.style.color ?? 'var(--pb-edge)'
    const marker = { type: MarkerType.ArrowClosed, color, width: 16, height: 16 }
    const edge: RFEdge = {
      id: rec.id,
      source: rec.from,
      target: rec.to,
      type: 'floating',
      data: { rec },
      selected,
      markerEnd: rec.style.arrow !== 'none' ? marker : undefined,
      markerStart: rec.style.arrow === 'both' ? marker : undefined,
      zIndex: 0
    }
    edgeCache.set(rec, { key, edge })
    return edge
  })
}
