import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createBoard, createWorkspaceMeta } from '../../../src/shared/model'
import type { BoardCommit } from '../../../src/renderer/store/workspace'

const save = vi.fn(async () => {})
const saveMeta = vi.fn(async () => {})
const deleteFile = vi.fn(async () => {})
;(globalThis as any).window = { pb: { board: { save, deleteFile }, workspace: { saveMeta } } }

const { useWorkspace, onBoardCommit, history } = await import('../../../src/renderer/store/workspace')

function load() {
  const b = createBoard('Root', null)
  useWorkspace.getState().loadResult({ root: '/w', meta: createWorkspaceMeta('W', b.id), boards: [b], recovered: [] })
  return b
}

describe('commit funnel', () => {
  let seen: BoardCommit[]
  let off: () => void
  beforeEach(() => {
    seen = []
    off?.()
    off = onBoardCommit((c) => seen.push(c))
  })

  it('reports load, edit, silent, undo and redo with prev and next', () => {
    const b = load()
    expect(seen.map((c) => c.kind)).toEqual(['load'])
    const s = useWorkspace.getState()
    s.change(b.id, (d) => { d.title = 'A' })
    s.changeSilently(b.id, (d) => { d.viewport.zoom = 2 })
    s.undo()
    s.redo()
    expect(seen.map((c) => c.kind)).toEqual(['load', 'edit', 'silent', 'undo', 'redo'])
    const edit = seen[1]
    expect(edit.prev?.title).toBe('Root')
    expect(edit.next?.title).toBe('A')
    expect(edit.origin).toBe('local')
    expect(seen.every((c) => c.boardId === b.id)).toBe(true)
  })

  it('passes the origin through and reports create and delete', async () => {
    const root = load()
    const s = useWorkspace.getState()
    s.change(root.id, (d) => { d.title = 'By agent' }, undefined, { origin: 'agent' })
    const child = s.createBoard(root.id, 'Child')
    await s.deleteBoardForever(child.id)
    const kinds = seen.map((c) => `${c.kind}:${c.origin}`)
    expect(kinds).toContain('edit:agent')
    expect(kinds).toContain('create:local')
    const del = seen.find((c) => c.kind === 'delete')!
    expect(del.next).toBeNull()
    expect(del.prev?.id).toBe(child.id)
  })

  it('a group makes one undo step however far apart the changes are', () => {
    vi.useFakeTimers()
    try {
      const b = load()
      const s = useWorkspace.getState()
      s.change(b.id, (d) => { d.title = 'one' }, undefined, { origin: 'agent', group: 'run1' })
      vi.advanceTimersByTime(5000)
      s.change(b.id, (d) => { d.title = 'two' }, undefined, { origin: 'agent', group: 'run1' })
      expect(history.topGroup(b.id)).toBe('run1')
      history.sealGroup(b.id, 'run1')
      s.change(b.id, (d) => { d.title = 'three' }, undefined, { origin: 'agent', group: 'run1' })
      s.undo()
      expect(useWorkspace.getState().boards[b.id].title).toBe('two')
      s.undo()
      expect(useWorkspace.getState().boards[b.id].title).toBe('Root')
    } finally {
      vi.useRealTimers()
    }
  })

  it('a throwing listener does not break the change', () => {
    const b = load()
    const bad = onBoardCommit(() => { throw new Error('boom') })
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    useWorkspace.getState().change(b.id, (d) => { d.title = 'still works' })
    expect(useWorkspace.getState().boards[b.id].title).toBe('still works')
    bad()
    err.mockRestore()
  })
})
