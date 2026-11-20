import type { Stroke } from '@shared/model'
import { newId } from '@shared/ids'
import { useWorkspace } from '../../store/workspace'
import { CLIP_PREFIX } from '../../canvas/clipboard'
import { strokeBounds, translateStroke } from './shapes'

function cur(): { boardId: string; ids: string[] } | null {
  const s = useWorkspace.getState()
  if (!s.currentBoardId || s.strokeSelection.length === 0) return null
  return { boardId: s.currentBoardId, ids: s.strokeSelection }
}

/** Applies fn to each selected stroke as one undo step. */
export function updateSelectedStrokes(fn: (s: Stroke) => Stroke, mergeKey?: string): void {
  const c = cur()
  if (!c) return
  const set = new Set(c.ids)
  useWorkspace.getState().change(c.boardId, (b) => {
    b.strokes = b.strokes.map((s) => (set.has(s.id) ? fn(s) : s))
  }, mergeKey)
}

export function deleteSelectedStrokes(): void {
  const c = cur()
  if (!c) return
  const set = new Set(c.ids)
  useWorkspace.getState().change(c.boardId, (b) => {
    b.strokes = b.strokes.filter((s) => !set.has(s.id))
  })
  useWorkspace.getState().setStrokeSelection([])
}

export function duplicateSelectedStrokes(dx = 16, dy = 16): void {
  const c = cur()
  if (!c) return
  const s = useWorkspace.getState()
  const src = s.boards[c.boardId].strokes.filter((x) => c.ids.includes(x.id))
  const copies = src.map((x) => ({ ...translateStroke(x, dx, dy), id: newId() }))
  s.change(c.boardId, (b) => {
    b.strokes.push(...copies)
  })
  s.setStrokeSelection(copies.map((x) => x.id))
}

export function nudgeSelectedStrokes(dx: number, dy: number): void {
  updateSelectedStrokes((s) => translateStroke(s, dx, dy), 'stroke-nudge')
}

/** Moves the selected strokes to the top (front) or bottom (back) of the drawing order. */
export function reorderSelectedStrokes(dir: 'front' | 'back'): void {
  const c = cur()
  if (!c) return
  const set = new Set(c.ids)
  useWorkspace.getState().change(c.boardId, (b) => {
    const picked = b.strokes.filter((s) => set.has(s.id))
    const rest = b.strokes.filter((s) => !set.has(s.id))
    b.strokes = dir === 'front' ? [...rest, ...picked] : [...picked, ...rest]
  })
}

export async function copySelectedStrokes(cut = false): Promise<void> {
  const c = cur()
  if (!c) return
  const strokes = useWorkspace.getState().boards[c.boardId].strokes.filter((x) => c.ids.includes(x.id))
  await navigator.clipboard.writeText(CLIP_PREFIX + JSON.stringify({ nodes: [], edges: [], strokes }))
  if (cut) deleteSelectedStrokes()
}

/** How far a pasted copy sits from an original it would otherwise cover (the same step as Ctrl+D). */
const PASTE_STEP = 16

/**
 * The move that puts a pasted drawing (given its original bounds) in place. The copy is centred on the paste
 * point, as pasted nodes are. When that point is on the middle of the original (the pointer has not moved since
 * the copy), the copy would hide the original, so it sits one step down and right of it instead.
 */
export function pasteShift(orig: { x: number; y: number; w: number; h: number }, at: { x: number; y: number }): { dx: number; dy: number } {
  const dx = at.x - (orig.x + orig.w / 2)
  const dy = at.y - (orig.y + orig.h / 2)
  if (Math.abs(dx) < PASTE_STEP && Math.abs(dy) < PASTE_STEP) return { dx: PASTE_STEP, dy: PASTE_STEP }
  return { dx, dy }
}

/** Pastes copied strokes centred on `at`, or one step off the original when `at` is on its middle. */
export function pasteStrokes(strokes: Stroke[], at: { x: number; y: number }): void {
  const s = useWorkspace.getState()
  const orig = boundsOfStrokes(strokes)
  if (!s.currentBoardId || !orig) return
  const { dx, dy } = pasteShift(orig, at)
  const copies = strokes.map((st) => ({ ...translateStroke(st, dx, dy), id: newId() }))
  s.change(s.currentBoardId, (b) => {
    b.strokes.push(...copies)
  })
  s.setStrokeSelection(copies.map((x) => x.id))
}

/** Union bounds of the given strokes. */
export function boundsOfStrokes(strokes: Stroke[]): { x: number; y: number; w: number; h: number } | null {
  if (!strokes.length) return null
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  for (const s of strokes) {
    const b = strokeBounds(s)
    x0 = Math.min(x0, b.x)
    y0 = Math.min(y0, b.y)
    x1 = Math.max(x1, b.x + b.w)
    y1 = Math.max(y1, b.y + b.h)
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }
}
