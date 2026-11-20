import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createBoard, createWorkspaceMeta, type Stroke } from '../../../src/shared/model'

;(globalThis as any).window = { pb: { board: { save: vi.fn(async () => {}), deleteFile: vi.fn(async () => {}) }, workspace: { saveMeta: vi.fn(async () => {}) } } }

const { useWorkspace } = await import('../../../src/renderer/store/workspace')
const { pasteStrokes, boundsOfStrokes } = await import('../../../src/renderer/features/draw/strokeActions')

const line = (id: string, a: [number, number], b: [number, number]): Stroke => ({
  id, kind: 'line', points: [[a[0], a[1], 0.5], [b[0], b[1], 0.5]], color: '#fff', size: 4, opacity: 1
})

/** A drawing 200 x 100 with its top-left corner at (1000, 500), already on the board. */
function load(): { original: Stroke[] } {
  const b = createBoard('Root', null)
  useWorkspace.getState().loadResult({ root: '/w', meta: createWorkspaceMeta('W', b.id), boards: [b], recovered: [] })
  const original = [line('a', [1000, 500], [1200, 500]), line('b', [1000, 600], [1200, 600])]
  useWorkspace.getState().change(b.id, (d) => { d.strokes.push(...original) })
  return { original }
}

function pasted(original: Stroke[]): Stroke[] {
  const ids = new Set(original.map((s) => s.id))
  const s = useWorkspace.getState()
  return s.boards[s.currentBoardId!].strokes.filter((x) => !ids.has(x.id))
}

describe('pasting a strokes-only drawing', () => {
  let original: Stroke[]
  beforeEach(() => {
    ;({ original } = load())
  })

  it('centres the copy on the paste point when that point is away from the original', () => {
    pasteStrokes(original, { x: 300, y: 300 })
    const b = boundsOfStrokes(pasted(original))!
    expect(b.x + b.w / 2).toBeCloseTo(300, 5)
    expect(b.y + b.h / 2).toBeCloseTo(300, 5)
    expect(b.w).toBe(200)
    expect(b.h).toBe(100)
  })

  it('offsets the copy from the original when the pointer is still on it', () => {
    const o = boundsOfStrokes(original)!
    // The pointer rests on the middle of the drawing, where it was clicked to select it.
    pasteStrokes(original, { x: o.x + o.w / 2, y: o.y + o.h / 2 })
    const b = boundsOfStrokes(pasted(original))!
    expect(b.x).toBe(o.x + 16)
    expect(b.y).toBe(o.y + 16)
  })

  it('offsets the copy when the pointer is a few pixels from the middle of the original', () => {
    const o = boundsOfStrokes(original)!
    pasteStrokes(original, { x: o.x + o.w / 2 + 5, y: o.y + o.h / 2 - 7 })
    const b = boundsOfStrokes(pasted(original))!
    expect(b.x).toBe(o.x + 16)
    expect(b.y).toBe(o.y + 16)
  })

  it('selects the copies and gives them new ids', () => {
    pasteStrokes(original, { x: 300, y: 300 })
    const copies = pasted(original)
    expect(copies).toHaveLength(2)
    expect(copies.every((c) => !original.some((o) => o.id === c.id))).toBe(true)
    expect(useWorkspace.getState().strokeSelection.sort()).toEqual(copies.map((c) => c.id).sort())
  })
})
