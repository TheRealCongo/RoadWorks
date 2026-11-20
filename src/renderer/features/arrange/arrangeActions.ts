import type { Board, NodeRecord } from '@shared/model'
import { align, arrange, distribute, tidy, type AlignHow, type ArrangeItem, type ArrangeOptions, type SortKey } from '@shared/arrange'
import { getNodeDef } from '../../nodes/registry'
import { absolutePos, nodeMap, setParent } from '../../store/boardOps'
import { useWorkspace } from '../../store/workspace'
import { makeNode } from '../../canvas/actions'
import { notify } from '../../store/notices'

/** Frame padding used when arranging a frame's children: room for the title bar. */
const FRAME_PAD = 24
const FRAME_TOP = 56

export const SORT_LABELS: Record<SortKey, string> = {
  type: 'type',
  color: 'color',
  tag: 'tag',
  status: 'status',
  due: 'due date',
  priority: 'priority',
  title: 'title'
}

/** Builds arrange items in absolute board coordinates. */
export function itemsFor(b: Board, ids: string[]): ArrangeItem[] {
  const map = nodeMap(b)
  const out: ArrangeItem[] = []
  for (const id of ids) {
    const n = map.get(id)
    if (!n) continue
    const def = getNodeDef(n.type)
    let title = ''
    try {
      title = (def?.toText(n.data) ?? '').split('\n')[0].trim()
    } catch {
      title = ''
    }
    const tasks = (() => {
      try {
        return def?.tasks?.(n.data) ?? []
      } catch {
        return []
      }
    })()
    const open = tasks.filter((t) => !t.done)
    const dues = open.map((t) => t.due).filter((d): d is string => !!d).sort()
    const tags = [...new Set(tasks.flatMap((t) => t.tags))]
    const p = absolutePos(b, id, map)
    const item: ArrangeItem = { id, x: p.x, y: p.y, w: n.w, h: n.h, type: n.type, title }
    if (n.color) item.color = n.color
    if (tags.length) item.tags = tags
    if (tasks.length) {
      item.done = open.length === 0
      item.priority = Math.max(0, ...(open.length ? open : tasks).map((t) => t.priority))
    }
    if (dues.length) item.due = dues[0]
    if (n.locked) item.locked = true
    out.push(item)
  }
  return out
}

interface Target {
  board: Board
  ids: string[]
  /** The frame whose children are being arranged, if any. */
  frame?: NodeRecord
}

/**
 * What an arrange acts on: the selection; or, when the selection is one frame, its children;
 * or, with nothing selected, the board's top-level nodes.
 */
export function arrangeTarget(boardId?: string, ids?: string[]): Target | null {
  const s = useWorkspace.getState()
  const bid = boardId ?? s.currentBoardId
  const board = bid ? s.boards[bid] : undefined
  if (!board) return null
  const sel = (ids ?? s.selection).filter((id) => board.nodes.some((n) => n.id === id))
  if (sel.length === 1) {
    const only = board.nodes.find((n) => n.id === sel[0])!
    if (only.type === 'frame') {
      const kids = board.nodes.filter((n) => n.parentId === only.id).map((n) => n.id)
      return { board, ids: kids, frame: only }
    }
  }
  if (sel.length > 0) {
    // Arrange only the outermost selected nodes; children move with their parent.
    const set = new Set(sel)
    const top = sel.filter((id) => {
      const n = board.nodes.find((x) => x.id === id)
      return !(n?.parentId && set.has(n.parentId))
    })
    return { board, ids: top }
  }
  return { board, ids: board.nodes.filter((n) => !n.parentId).map((n) => n.id) }
}

/** Writes absolute positions back as parent-relative ones. */
function applyAbsolute(d: Board, positions: Record<string, { x: number; y: number }>): void {
  const map = nodeMap(d)
  for (const [id, p] of Object.entries(positions)) {
    const n = map.get(id)
    if (!n || n.locked) continue
    const parent = n.parentId ? absolutePos(d, n.parentId, map) : { x: 0, y: 0 }
    n.x = Math.round(p.x - parent.x)
    n.y = Math.round(p.y - parent.y)
  }
}

/** Grows a frame (never shrinks it) so the given children fit inside with padding. */
function growFrameToFit(d: Board, frameId: string, childIds: string[]): void {
  const frame = d.nodes.find((n) => n.id === frameId)
  if (!frame) return
  let right = 0
  let bottom = 0
  for (const n of d.nodes) {
    if (!childIds.includes(n.id) || n.parentId !== frameId) continue
    right = Math.max(right, n.x + n.w)
    bottom = Math.max(bottom, n.y + n.h)
  }
  frame.w = Math.max(frame.w, right + FRAME_PAD)
  frame.h = Math.max(frame.h, bottom + FRAME_PAD)
}

function animate(): void {
  if (typeof document === 'undefined') return
  const el = document.querySelector('.react-flow')
  if (!el) return
  el.classList.add('pb-arranging')
  setTimeout(() => el.classList.remove('pb-arranging'), 220)
}

export interface RunOptions {
  boardId?: string
  ids?: string[]
  /** Undo merge key; smart frames pass one so repeated re-arranges collapse. */
  mergeKey?: string
  quiet?: boolean
}

/** Positions the opts would produce, without applying them (smart frames use this to skip no-ops). */
export function computeArrange(t: Target, opts: ArrangeOptions): ReturnType<typeof arrange> {
  const items = itemsFor(t.board, t.ids)
  const edges = t.board.edges.map((e) => ({ from: e.from, to: e.to }))
  let origin = opts.origin
  if (!origin && t.frame) {
    const fp = absolutePos(t.board, t.frame.id)
    origin = { x: fp.x + FRAME_PAD, y: fp.y + FRAME_TOP }
  }
  return arrange(items, edges, { ...opts, origin })
}

export function runArrange(opts: ArrangeOptions, run: RunOptions = {}): boolean {
  const t = arrangeTarget(run.boardId, run.ids)
  if (!t || t.ids.length === 0) {
    if (!run.quiet) notify('warn', 'Nothing to arrange. Select some cards, a frame, or leave nothing selected to arrange the board.')
    return false
  }
  const result = computeArrange(t, opts)
  const s = useWorkspace.getState()
  const commonParent = t.frame?.id ?? commonParentOf(t.board, t.ids)
  let newFrames: string[] = []
  s.change(
    t.board.id,
    (d) => {
      applyAbsolute(d, result.positions)
      if (opts.groupFrames && result.groups?.length) {
        newFrames = result.groups.map((g) => {
          const f = makeNode('frame', g.rect.x, g.rect.y, { title: g.label }, { w: g.rect.w, h: g.rect.h })
          f.z = Math.min(...d.nodes.filter((n) => g.ids.includes(n.id)).map((n) => n.z), 0) - 1
          d.nodes.push(f)
          if (commonParent) setParent(d, f.id, commonParent)
          for (const id of g.ids) setParent(d, id, f.id)
          d.frameOrder = [...(d.frameOrder ?? []), f.id]
          return f.id
        })
      }
      if (t.frame) growFrameToFit(d, t.frame.id, newFrames.length ? newFrames : t.ids)
    },
    run.mergeKey
  )
  if (!run.mergeKey) s.sealHistory()
  animate()
  return true
}

function commonParentOf(b: Board, ids: string[]): string | undefined {
  const parents = new Set(ids.map((id) => b.nodes.find((n) => n.id === id)?.parentId))
  return parents.size === 1 ? [...parents][0] : undefined
}

function selectedItems(min: number): { board: Board; items: ArrangeItem[] } | null {
  const s = useWorkspace.getState()
  const board = s.currentBoardId ? s.boards[s.currentBoardId] : undefined
  if (!board) return null
  const set = new Set(s.selection)
  const ids = s.selection.filter((id) => {
    const n = board.nodes.find((x) => x.id === id)
    return n && !(n.parentId && set.has(n.parentId))
  })
  if (ids.length < min) {
    notify('warn', `Select at least ${min} cards first.`)
    return null
  }
  return { board, items: itemsFor(board, ids) }
}

function applyPositions(board: Board, positions: Record<string, { x: number; y: number }>): void {
  useWorkspace.getState().change(board.id, (d) => applyAbsolute(d, positions))
  useWorkspace.getState().sealHistory()
  animate()
}

export function runAlign(how: AlignHow): void {
  const sel = selectedItems(2)
  if (sel) applyPositions(sel.board, align(sel.items, how))
}

export function runDistribute(axis: 'h' | 'v'): void {
  const sel = selectedItems(3)
  if (sel) applyPositions(sel.board, distribute(sel.items, axis))
}

export function runTidy(): void {
  const t = arrangeTarget()
  if (!t || t.ids.length < 2) return
  applyPositions(t.board, tidy(itemsFor(t.board, t.ids)))
}
