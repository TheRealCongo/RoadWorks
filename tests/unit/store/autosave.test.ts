import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createBoard, createWorkspaceMeta } from '../../../src/shared/model'

const save = vi.fn()
const saveMeta = vi.fn(async () => {})
;(globalThis as any).window = { pb: { board: { save }, workspace: { saveMeta } } }

const { useWorkspace } = await import('../../../src/renderer/store/workspace')

function load() {
  const b = createBoard('Root', null)
  useWorkspace.getState().loadResult({ root: '/w', meta: createWorkspaceMeta('W', b.id), boards: [b], recovered: [] })
  return b
}

describe('autosave', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    save.mockReset()
  })
  afterEach(() => vi.useRealTimers())

  it('saves once, 800 ms after a burst of changes', async () => {
    save.mockResolvedValue(undefined)
    const b = load()
    for (let i = 0; i < 5; i++) {
      useWorkspace.getState().change(b.id, (d) => { d.title = 'T' + i })
      await vi.advanceTimersByTimeAsync(100)
    }
    expect(save).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(800)
    expect(save).toHaveBeenCalledTimes(1)
    expect(save.mock.calls[0][0].title).toBe('T4')
    expect(useWorkspace.getState().dirty[b.id]).toBeUndefined()
  })

  it('a failed save sets saveError and retries', async () => {
    save.mockRejectedValueOnce(new Error('EPERM: locked')).mockResolvedValue(undefined)
    const b = load()
    useWorkspace.getState().change(b.id, (d) => { d.title = 'X' })
    await vi.advanceTimersByTimeAsync(800)
    expect(useWorkspace.getState().saveError).toMatch(/EPERM/)
    expect(useWorkspace.getState().dirty[b.id]).toBe(true)
    await vi.advanceTimersByTimeAsync(2000)
    expect(save).toHaveBeenCalledTimes(2)
    expect(useWorkspace.getState().saveError).toBeNull()
    expect(useWorkspace.getState().dirty[b.id]).toBeUndefined()
  })

  it('flushSaves writes pending boards immediately', async () => {
    save.mockResolvedValue(undefined)
    const b = load()
    useWorkspace.getState().change(b.id, (d) => { d.title = 'Now' })
    await useWorkspace.getState().flushSaves()
    expect(save).toHaveBeenCalledTimes(1)
  })

  it('undo restores the previous state and marks dirty', async () => {
    save.mockResolvedValue(undefined)
    const b = load()
    useWorkspace.getState().change(b.id, (d) => { d.title = 'Changed' })
    useWorkspace.getState().undo()
    expect(useWorkspace.getState().boards[b.id].title).toBe('Root')
    useWorkspace.getState().redo()
    expect(useWorkspace.getState().boards[b.id].title).toBe('Changed')
  })

  it('flushSaves reports boards that still could not be saved', async () => {
    save.mockRejectedValue(new Error('EBUSY: locked by OneDrive'))
    const b = load()
    useWorkspace.getState().change(b.id, (d) => { d.title = 'Locked' })
    const r = await useWorkspace.getState().flushSaves()
    expect(r.ok).toBe(false)
    expect(r.unsaved).toEqual(['Locked'])
    expect(r.error).toMatch(/EBUSY/)
    save.mockResolvedValue(undefined)
    const r2 = await useWorkspace.getState().flushSaves()
    expect(r2.ok).toBe(true)
  })
})
