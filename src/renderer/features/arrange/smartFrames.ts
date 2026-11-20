import type { Board, NodeRecord } from '@shared/model'
import type { ArrangeOptions, SortKey } from '@shared/arrange'
import { onBoardCommit, useWorkspace } from '../../store/workspace'
import { absolutePos, nodeMap } from '../../store/boardOps'
import { arrangeTarget, computeArrange, runArrange } from './arrangeActions'

/** A frame that keeps its children arranged: frame.data.arrange. */
export interface SmartArrange {
  mode: ArrangeOptions['mode']
  sortBy?: SortKey
  direction?: 'LR' | 'TB'
}

const DELAY_MS = 300
const timers = new Map<string, ReturnType<typeof setTimeout>>()
let started: (() => void) | null = null

function smartOf(n: NodeRecord): SmartArrange | null {
  if (n.type !== 'frame') return null
  const a = (n.data as { arrange?: SmartArrange } | null)?.arrange
  return a && a.mode ? a : null
}

/** What a frame's arrangement depends on: which children it has and their sizes. */
function signature(b: Board, frameId: string): string {
  return b.nodes
    .filter((n) => n.parentId === frameId)
    .map((n) => `${n.id}:${n.w}x${n.h}`)
    .sort()
    .join('|')
}

/** Re-arranges a smart frame unless its children are already where the arrangement puts them. */
export function rearrangeFrame(boardId: string, frameId: string): boolean {
  const s = useWorkspace.getState()
  const board = s.boards[boardId]
  const frame = board?.nodes.find((n) => n.id === frameId)
  const smart = frame && smartOf(frame)
  if (!board || !frame || !smart) return false
  const t = arrangeTarget(boardId, [frameId])
  if (!t || t.ids.length === 0) return false
  const want = computeArrange(t, { ...smart })
  const map = nodeMap(board)
  const same = Object.entries(want.positions).every(([id, p]) => {
    const n = map.get(id)
    if (!n || n.locked) return true
    const abs = absolutePos(board, id, map)
    return Math.round(abs.x) === Math.round(p.x) && Math.round(abs.y) === Math.round(p.y)
  })
  if (same) return false
  return runArrange({ ...smart }, { boardId, ids: [frameId], mergeKey: 'smart-frame:' + frameId, quiet: true })
}

function schedule(boardId: string, frameId: string): void {
  const key = boardId + '/' + frameId
  const old = timers.get(key)
  if (old) clearTimeout(old)
  timers.set(
    key,
    setTimeout(function fire() {
      // Wait for the drop: arranging under the user's pointer would fight the drag.
      if (useWorkspace.getState().dragging) {
        timers.set(key, setTimeout(fire, DELAY_MS))
        return
      }
      timers.delete(key)
      rearrangeFrame(boardId, frameId)
    }, DELAY_MS)
  )
}

/** Watches every board change and re-arranges smart frames whose children changed. Idempotent. */
export function startSmartFrames(): () => void {
  if (started) return started
  const off = onBoardCommit((c) => {
    if (!c.prev || !c.next) return
    if (c.kind !== 'edit' && c.kind !== 'undo') return
    for (const f of c.next.nodes) {
      if (!smartOf(f)) continue
      const before = c.prev.nodes.find((n) => n.id === f.id)
      const turnedOn = !before || !smartOf(before) || JSON.stringify(smartOf(before)) !== JSON.stringify(smartOf(f))
      if (turnedOn || signature(c.prev, f.id) !== signature(c.next, f.id)) schedule(c.boardId, f.id)
    }
  })
  started = () => {
    off()
    for (const t of timers.values()) clearTimeout(t)
    timers.clear()
    started = null
  }
  return started
}
