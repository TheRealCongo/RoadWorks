import { useEffect, useRef } from 'react'
import { useReactFlow, useViewport } from '@xyflow/react'
import type { Stroke } from '@shared/model'
import { useWorkspace } from '../../store/workspace'
import { rotateStroke, scaleStroke, translateStroke } from './shapes'
import { boundsOfStrokes } from './strokeActions'

type Mode = { kind: 'move' } | { kind: 'scale'; corner: 'nw' | 'ne' | 'sw' | 'se' } | { kind: 'rotate' }

interface Drag {
  mode: Mode
  start: { x: number; y: number }
  orig: Stroke[]
  box: { x: number; y: number; w: number; h: number }
}

/** Box around the selected strokes: drag to move, corners to scale, the top knob to rotate. */
export function StrokeSelection({ boardId }: { boardId: string }): JSX.Element | null {
  const ids = useWorkspace((s) => s.strokeSelection)
  const strokes = useWorkspace((s) => s.boards[boardId]?.strokes)
  const { zoom } = useViewport()
  const rf = useReactFlow()
  const drag = useRef<Drag | null>(null)

  const selected = (strokes ?? []).filter((s) => ids.includes(s.id))
  const box = boundsOfStrokes(selected)

  const begin = (mode: Mode, clientX: number, clientY: number): void => {
    const b = useWorkspace.getState().boards[boardId]
    const sel = useWorkspace.getState().strokeSelection
    const orig = b.strokes.filter((s) => sel.includes(s.id))
    const bx = boundsOfStrokes(orig)
    if (!bx) return
    drag.current = { mode, start: rf.screenToFlowPosition({ x: clientX, y: clientY }), orig, box: bx }
    const move = (e: PointerEvent): void => {
      const d = drag.current
      if (!d) return
      const p = rf.screenToFlowPosition({ x: e.clientX, y: e.clientY })
      let next: Stroke[]
      if (d.mode.kind === 'move') {
        const dx = p.x - d.start.x
        const dy = p.y - d.start.y
        next = d.orig.map((s) => translateStroke(s, dx, dy))
      } else if (d.mode.kind === 'scale') {
        const c = d.mode.corner
        const fixedX = c.includes('w') ? d.box.x + d.box.w : d.box.x
        const fixedY = c.includes('n') ? d.box.y + d.box.h : d.box.y
        let w = Math.max(4, Math.abs(p.x - fixedX))
        let h = Math.max(4, Math.abs(p.y - fixedY))
        if (e.shiftKey && d.box.w > 0 && d.box.h > 0) {
          const k = Math.max(w / d.box.w, h / d.box.h)
          w = d.box.w * k
          h = d.box.h * k
        }
        const to = { x: c.includes('w') ? fixedX - w : fixedX, y: c.includes('n') ? fixedY - h : fixedY, w, h }
        next = d.orig.map((s) => scaleStroke(s, d.box, to))
      } else {
        const cx = d.box.x + d.box.w / 2
        const cy = d.box.y + d.box.h / 2
        let a = Math.atan2(p.y - cy, p.x - cx) - Math.atan2(d.start.y - cy, d.start.x - cx)
        if (e.shiftKey) a = Math.round(a / (Math.PI / 12)) * (Math.PI / 12)
        next = d.orig.map((s) => rotateStroke(s, a, cx, cy))
      }
      const byId = new Map(next.map((s) => [s.id, s]))
      useWorkspace.getState().change(boardId, (bd) => {
        bd.strokes = bd.strokes.map((s) => byId.get(s.id) ?? s)
      }, 'stroke-xform')
    }
    const up = (): void => {
      drag.current = null
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
      useWorkspace.getState().sealHistory()
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
  }

  // Pressing a stroke with the select tool selects it and starts moving it in one gesture. The move starts inside
  // that pointerdown, so its pointerup listener is in place before a quick click can release the button.
  useEffect(() => {
    const press = (e: Event): void => {
      const d = (e as CustomEvent<{ clientX: number; clientY: number }>).detail
      begin({ kind: 'move' }, d.clientX, d.clientY)
    }
    window.addEventListener('pb:stroke-press', press)
    return () => window.removeEventListener('pb:stroke-press', press)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [boardId])

  if (!box || ids.length === 0) return null
  const pad = 6 / zoom
  const knob = 10 / zoom
  const r = { x: box.x - pad, y: box.y - pad, w: box.w + pad * 2, h: box.h + pad * 2 }
  const corner = (c: 'nw' | 'ne' | 'sw' | 'se'): JSX.Element => (
    <div
      key={c}
      className={`pb-stroke-handle ${c}`}
      style={{ width: knob, height: knob, left: (c.includes('w') ? 0 : r.w) - knob / 2, top: (c.includes('n') ? 0 : r.h) - knob / 2, borderWidth: 1.5 / zoom }}
      onPointerDown={(e) => {
        e.stopPropagation()
        e.preventDefault()
        begin({ kind: 'scale', corner: c }, e.clientX, e.clientY)
      }}
    />
  )
  return (
    <div
      className="pb-stroke-sel"
      data-testid="stroke-selection"
      style={{ left: r.x, top: r.y, width: r.w, height: r.h, borderWidth: 1.5 / zoom }}
      onPointerDown={(e) => {
        if (e.button !== 0) return
        e.stopPropagation()
        e.preventDefault()
        begin({ kind: 'move' }, e.clientX, e.clientY)
      }}
    >
      {(['nw', 'ne', 'sw', 'se'] as const).map(corner)}
      <div className="pb-stroke-rotate-stem" style={{ left: r.w / 2, top: -22 / zoom, height: 22 / zoom, width: 1.5 / zoom }} />
      <div
        className="pb-stroke-handle rotate"
        title="Rotate (Shift snaps to 15°)"
        style={{ width: knob * 1.2, height: knob * 1.2, left: r.w / 2 - (knob * 1.2) / 2, top: -22 / zoom - knob * 0.6, borderWidth: 1.5 / zoom }}
        onPointerDown={(e) => {
          e.stopPropagation()
          e.preventDefault()
          begin({ kind: 'rotate' }, e.clientX, e.clientY)
        }}
      />
    </div>
  )
}
