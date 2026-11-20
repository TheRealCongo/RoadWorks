import { useEffect, useRef, useState, type FC } from 'react'
import { create } from 'zustand'
import type { LucideIcon } from 'lucide-react'
import { X } from 'lucide-react'
import { isTypingTarget } from '../canvas/shortcuts'
import { useWorkspace } from '../store/workspace'

/** A docked right-hand panel (Library, Threads, Agent, ...). Features register one; the shell hosts it. */
export interface SidePanelDef {
  id: string
  title: string
  icon: LucideIcon
  /** Toolbar order; lower comes first. */
  order: number
  /** Toggles the panel. Plain letters only fire outside text fields. */
  hotkey?: { key: string; ctrl?: boolean; shift?: boolean }
  /** Only offered on a board (not in Tasks or Templates). Default true. */
  boardOnly?: boolean
  Component: FC
}

const defs = new Map<string, SidePanelDef>()

export function registerSidePanel(d: SidePanelDef): void {
  defs.set(d.id, d)
}

export function sidePanels(): SidePanelDef[] {
  return [...defs.values()].sort((a, b) => a.order - b.order)
}

export const useSidePanel = create<{ open: string | null; show(id: string): void; hide(): void; toggle(id: string): void }>((set, get) => ({
  open: null,
  show: (id) => set({ open: id }),
  hide: () => set({ open: null }),
  toggle: (id) => set({ open: get().open === id ? null : id })
}))

function hotkeyLabel(h: SidePanelDef['hotkey']): string {
  if (!h) return ''
  return `${h.ctrl ? 'Ctrl+' : ''}${h.shift ? 'Shift+' : ''}${h.key.toUpperCase()}`
}

/** Pane-head buttons, one per registered panel (the toolbar's Panels buttons do the same). */
export function SidePanelButtons(): JSX.Element {
  const open = useSidePanel((s) => s.open)
  const view = useWorkspace((s) => s.view)
  return (
    <>
      {sidePanels()
        .filter((d) => d.boardOnly === false || view === 'board')
        .map((d) => (
          <button
            key={d.id}
            className={`pb-icon-btn ${open === d.id ? 'on' : ''}`}
            title={d.hotkey ? `${d.title} (${hotkeyLabel(d.hotkey)})` : d.title}
            aria-label={d.title}
            aria-pressed={open === d.id}
            onClick={() => useSidePanel.getState().toggle(d.id)}
          >
            <d.icon size={16} />
          </button>
        ))}
    </>
  )
}

/** The docked panel: a pane right of the canvas, with a banded head. */
export function SidePanelHost(): JSX.Element | null {
  const open = useSidePanel((s) => s.open)
  const view = useWorkspace((s) => s.view)
  const [width, setWidth] = useState(340)
  const drag = useRef<{ x: number; w: number } | null>(null)

  useEffect(() => {
    const k = (e: KeyboardEvent): void => {
      const mod = e.ctrlKey || e.metaKey
      for (const d of defs.values()) {
        const h = d.hotkey
        if (!h || e.key.toLowerCase() !== h.key.toLowerCase()) continue
        if (!!h.ctrl !== mod || !!h.shift !== e.shiftKey || e.altKey) continue
        if (!h.ctrl && isTypingTarget(e.target)) continue
        if (d.boardOnly !== false && useWorkspace.getState().view !== 'board') continue
        e.preventDefault()
        useSidePanel.getState().toggle(d.id)
        return
      }
    }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [])

  const def = open ? defs.get(open) : undefined
  if (!def || (def.boardOnly !== false && view !== 'board')) return null
  return (
    <aside className="pane pb-sidepanel" style={{ width }} aria-label={def.title} data-panel={def.id} data-pane={def.id}>
      <div
        className="pb-sidepanel-resize"
        onPointerDown={(e) => {
          drag.current = { x: e.clientX, w: width }
          e.currentTarget.setPointerCapture(e.pointerId)
        }}
        onPointerMove={(e) => {
          if (drag.current) setWidth(Math.min(720, Math.max(260, drag.current.w + drag.current.x - e.clientX)))
        }}
        onPointerUp={() => { drag.current = null }}
      />
      <div className="pane-head">
        <span className="title">{def.title}</span>
        <span className="grow" />
        <button className="pb-icon-btn" onClick={() => useSidePanel.getState().hide()} aria-label={`Close ${def.title}`} title="Close">
          <X size={15} />
        </button>
      </div>
      <div className="pane-body pb-sidepanel-body">
        <def.Component />
      </div>
    </aside>
  )
}
