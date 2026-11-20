import { useEffect } from 'react'
import { create } from 'zustand'
import { ChevronLeft, ChevronRight, X } from 'lucide-react'
import { useWorkspace } from '../../store/workspace'
import { orderedFrames } from '../export/exporters'
import { frameRect } from '../export/capture'
import { flow } from '../../canvas/flowApi'
import { notify } from '../../store/notices'

export const usePresent = create<{ active: boolean; index: number; start(): void; stop(): void; go(i: number): void }>((set, get) => ({
  active: false,
  index: 0,
  start: () => {
    const s = useWorkspace.getState()
    const b = s.currentBoardId ? s.boards[s.currentBoardId] : null
    if (!b || orderedFrames(b).length === 0) {
      notify('info', 'Add frames to present. Each frame is one slide (Ctrl+Shift+F wraps the selection in a frame).')
      return
    }
    s.setSelection([])
    s.setEditing(null)
    set({ active: true, index: 0 })
    void document.documentElement.requestFullscreen?.().catch(() => {})
  },
  stop: () => {
    set({ active: false })
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {})
  },
  go: (i) => set({ index: Math.max(0, i), active: get().active })
}))

export function Presenter(): JSX.Element | null {
  const { active, index, stop, go } = usePresent()
  const board = useWorkspace((s) => (s.currentBoardId ? s.boards[s.currentBoardId] : null))
  const frames = board ? orderedFrames(board) : []
  const f = frames[Math.min(index, frames.length - 1)]

  useEffect(() => {
    document.documentElement.classList.toggle('pb-presenting', active)
    return () => document.documentElement.classList.remove('pb-presenting')
  }, [active])

  useEffect(() => {
    if (!active || !board || !f) return
    const r = frameRect(board, f.id)
    if (r) void flow()?.fitBounds({ x: r.x, y: r.y, width: r.w, height: r.h }, { padding: 0.04, duration: 500 })
  }, [active, board, f])

  useEffect(() => {
    if (!active) return
    const k = (e: KeyboardEvent): void => {
      if (['ArrowRight', 'PageDown', ' ', 'Enter'].includes(e.key)) go(Math.min(frames.length - 1, index + 1))
      else if (['ArrowLeft', 'PageUp', 'Backspace'].includes(e.key)) go(index - 1)
      else if (e.key === 'Home') go(0)
      else if (e.key === 'End') go(frames.length - 1)
      else if (e.key === 'Escape') stop()
      else return
      e.preventDefault()
      e.stopPropagation()
    }
    const fs = (): void => {
      if (!document.fullscreenElement) stop()
    }
    window.addEventListener('keydown', k, true)
    document.addEventListener('fullscreenchange', fs)
    return () => {
      window.removeEventListener('keydown', k, true)
      document.removeEventListener('fullscreenchange', fs)
    }
  }, [active, index, frames.length, go, stop])

  if (!active || !f) return null
  return (
    <div className="pb-present-bar">
      <button className="pb-icon-btn" onClick={() => go(index - 1)} disabled={index === 0} aria-label="Previous">
        <ChevronLeft size={18} />
      </button>
      <span>
        {index + 1} / {frames.length}: {(f.data as { title?: string }).title || 'Frame'}
      </span>
      <button className="pb-icon-btn" onClick={() => go(index + 1)} disabled={index >= frames.length - 1} aria-label="Next">
        <ChevronRight size={18} />
      </button>
      <button className="pb-icon-btn" onClick={stop} aria-label="Stop presenting">
        <X size={16} />
      </button>
    </div>
  )
}
