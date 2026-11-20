import { useEffect } from 'react'
import { create } from 'zustand'
import { ContextMenu } from '../../ui/Menu'
import { arrangeMenuItems } from './arrangeMenu'
import { useWorkspace } from '../../store/workspace'

/** Ctrl+Shift+L: the Arrange menu at the selection (or the canvas centre). */
export const useArrangePopover = create<{ at: { x: number; y: number } | null; show(at?: { x: number; y: number }): void; hide(): void }>((set) => ({
  at: null,
  show: (at) => set({ at: at ?? defaultPoint() }),
  hide: () => set({ at: null })
}))

function defaultPoint(): { x: number; y: number } {
  const tb = document.querySelector('.pb-seltool') as HTMLElement | null
  if (tb) {
    const r = tb.getBoundingClientRect()
    return { x: r.left, y: r.bottom + 6 }
  }
  const c = document.querySelector('.pb-canvas') as HTMLElement | null
  const r = c?.getBoundingClientRect()
  return r ? { x: r.left + r.width / 2 - 100, y: r.top + r.height / 3 } : { x: 200, y: 200 }
}

export function ArrangePopover(): JSX.Element | null {
  const at = useArrangePopover((s) => s.at)
  useEffect(() => {
    const k = (e: KeyboardEvent): void => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'l' && useWorkspace.getState().view === 'board') {
        e.preventDefault()
        useArrangePopover.getState().show()
      }
    }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [])
  return <ContextMenu menu={at ? { ...at, items: arrangeMenuItems() } : null} onClose={() => useArrangePopover.getState().hide()} />
}
