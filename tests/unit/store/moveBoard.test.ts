import { describe, it, expect, vi } from 'vitest'
import { createBoard, createWorkspaceMeta } from '../../../src/shared/model'

;(globalThis as any).window = { pb: { board: { save: vi.fn(async () => {}) }, workspace: { saveMeta: vi.fn(async () => {}) } } }
const { useWorkspace } = await import('../../../src/renderer/store/workspace')

describe('moveBoard', () => {
  function setup() {
    const root = createBoard('Root', null)
    useWorkspace.getState().loadResult({ root: '/w', meta: createWorkspaceMeta('W', root.id), boards: [root], recovered: [] })
    const s = useWorkspace.getState()
    const a = s.createBoard(root.id, 'A')
    const b = s.createBoard(root.id, 'B')
    const c = s.createBoard(a.id, 'C')
    return { root, a, b, c }
  }
  it('re-parents and orders before a sibling', () => {
    const { root, a, b, c } = setup()
    useWorkspace.getState().moveBoard(c.id, root.id, b.id)
    const s = useWorkspace.getState()
    expect(s.boards[c.id].parentBoardId).toBe(root.id)
    expect(s.meta!.boardOrder[root.id]).toEqual([a.id, c.id, b.id])
    expect(s.meta!.boardOrder[a.id]).toEqual([])
  })
  it('refuses to move a board into its own descendant', () => {
    const { a, c } = setup()
    useWorkspace.getState().moveBoard(a.id, c.id)
    expect(useWorkspace.getState().boards[a.id].parentBoardId).not.toBe(c.id)
  })
})
