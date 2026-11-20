import { memo, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { ViewportPortal, useReactFlow, useViewport } from '@xyflow/react'
import type { Stroke } from '@shared/model'
import { newId } from '@shared/ids'
import { useWorkspace, type Tool } from '../store/workspace'
import { useSettings } from '../store/settings'
import { eraseSegment, hitStrokeV2, nodesInLasso, shapeGeometry, strokeBounds, strokePivot, strokesInLasso } from '../features/draw/shapes'
import { libraryRefUrl, onIconResolverChange } from '../features/library/refs'
import { isTypingTarget } from './shortcuts'
import { absoluteRect, nodeMap } from '../store/boardOps'
import {
  copySelectedStrokes,
  deleteSelectedStrokes,
  duplicateSelectedStrokes,
  nudgeSelectedStrokes,
  reorderSelectedStrokes
} from '../features/draw/strokeActions'

const GRID = 24
const BOX_TOOLS: Tool[] = ['line', 'arrow', 'rect', 'ellipse', 'diamond', 'triangle', 'star', 'hexagon', 'callout', 'stamp']
const DRAW_TOOLS: Tool[] = ['pen', 'highlighter', 'polygon', 'text', 'lasso', 'eraser', ...BOX_TOOLS]

export function isDrawTool(t: Tool): boolean {
  return DRAW_TOOLS.includes(t)
}

function dashArray(s: Stroke): string | undefined {
  if (s.dash === 'dashed') return `${s.size * 3} ${s.size * 2}`
  if (s.dash === 'dotted') return `0.1 ${s.size * 2}`
  return undefined
}

function useResolverTick(): number {
  return useSyncExternalStore(
    (cb) => onIconResolverChange(cb),
    () => resolverTick,
    () => resolverTick
  )
}
let resolverTick = 0
onIconResolverChange(() => { resolverTick++ })

export const StrokeView = memo(function StrokeView({ s }: { s: Stroke }): JSX.Element {
  useResolverTick()
  const opacity = s.kind === 'highlighter' ? Math.min(s.opacity, 0.38) : s.opacity
  const pivot = s.rotation ? strokePivot(s) : null
  const transform = pivot ? `rotate(${(s.rotation! * 180) / Math.PI} ${pivot.x} ${pivot.y})` : undefined
  if (s.kind === 'text') {
    const [x, y] = s.points[0] ?? [0, 0]
    return (
      <text
        x={x}
        y={y}
        transform={transform}
        fill={s.color}
        opacity={opacity}
        fontSize={s.fontSize ?? 20}
        dominantBaseline="hanging"
        style={{ fontFamily: 'var(--pb-font)', fontWeight: 600, whiteSpace: 'pre' }}
      >
        {s.text ?? ''}
      </text>
    )
  }
  if (s.kind === 'stamp') {
    const b = strokeBounds({ ...s, rotation: 0 })
    const url = s.stamp ? libraryRefUrl(s.stamp) : null
    return url ? (
      <image href={url} x={b.x} y={b.y} width={b.w} height={b.h} opacity={opacity} transform={transform} preserveAspectRatio="xMidYMid meet" style={{ imageRendering: s.stamp?.kind === 'asset' && s.stamp.pixel ? 'pixelated' : undefined }} />
    ) : (
      <rect x={b.x} y={b.y} width={b.w} height={b.h} fill="none" stroke={s.color} strokeDasharray="4 3" opacity={0.6} transform={transform} />
    )
  }
  const g = shapeGeometry(s)
  if (s.kind === 'pen' || s.kind === 'highlighter') return <path d={g.d} fill={s.color} opacity={opacity} />
  return (
    <g opacity={opacity} transform={transform} stroke={s.color} strokeWidth={s.size} strokeLinecap="round" strokeLinejoin="round">
      <path d={g.d} fill={g.closed && s.fill ? s.fill : 'none'} strokeDasharray={dashArray(s)} />
      {g.arrowHeads.map((h, i) => (
        <path key={i} d={h} fill={s.color} />
      ))}
    </g>
  )
})

export function StrokeLayer({ strokes, draft, className, style }: { strokes: Stroke[]; draft?: Stroke | null; className?: string; style?: React.CSSProperties }): JSX.Element {
  return (
    <svg className={className ?? 'pb-strokes'} style={{ position: 'absolute', left: 0, top: 0, overflow: 'visible', pointerEvents: 'none', ...style }}>
      {strokes.map((s) => (
        <StrokeView key={s.id} s={s} />
      ))}
      {draft && <StrokeView s={draft} />}
    </svg>
  )
}

interface TextDraft {
  x: number
  y: number
}

export function DrawingLayer({ boardId }: { boardId: string }): JSX.Element | null {
  const strokes = useWorkspace((s) => s.boards[boardId]?.strokes)
  const tool = useWorkspace((s) => s.tool)
  const color = useWorkspace((s) => s.penColor)
  const size = useWorkspace((s) => s.penSize)
  const visible = useSettings((s) => s.settings.drawingLayerVisible)
  const gridSnap = useSettings((s) => s.settings.gridSnap)
  const rf = useReactFlow()
  const vp = useViewport()
  const [draft, setDraft] = useState<Stroke | null>(null)
  // The stroke being drawn as it grows. Pointer moves can arrive before the page has redrawn, so each one adds to this,
  // not to the `draft` state a handler last saw (that would drop the points that came in between, and the last ones at
  // the release). The state only mirrors it for drawing.
  const draftRef = useRef<Stroke | null>(null)
  const putDraft = (d: Stroke | null): void => {
    draftRef.current = d
    setDraft(d)
  }
  const [lasso, setLasso] = useState<[number, number][] | null>(null)
  const [poly, setPoly] = useState<[number, number, number][] | null>(null)
  const [hover, setHover] = useState<[number, number] | null>(null)
  const [textAt, setTextAt] = useState<TextDraft | null>(null)
  const erasing = useRef(false)
  // The lasso path as it grows. Pointer moves can arrive before the page has redrawn, so each one adds to this, not to
  // the `lasso` state a handler last saw (that would drop the points that came in between).
  const lassoPath = useRef<[number, number][] | null>(null)
  const pointerId = useRef<number | null>(null)

  const drawing = isDrawTool(tool)
  const all = strokes ?? []
  const behind = all.filter((s) => s.behind)
  const above = all.filter((s) => !s.behind)

  // Leaving the polygon tool (or the board) drops an unfinished polygon.
  useEffect(() => {
    if (tool !== 'polygon') setPoly(null)
    if (tool !== 'text') setTextAt(null)
  }, [tool, boardId])

  // With the select tool, a click on a stroke selects it (strokes sit above the nodes).
  useEffect(() => {
    const host = document.querySelector('.pb-canvas') as HTMLElement | null
    if (!host) return
    const down = (e: PointerEvent): void => {
      const s = useWorkspace.getState()
      if (s.tool !== 'select' || e.button !== 0 || !useSettings.getState().settings.drawingLayerVisible) return
      const t = e.target as HTMLElement
      if (t.closest('.nodrag, .pb-seltool, .pb-stroke-sel, .pb-stylebar, .react-flow__minimap, .react-flow__controls, .pb-zoombar, .pb-thread-pop, .pb-thread-pin')) return
      if (!t.closest('.react-flow__pane, .react-flow__node, .react-flow__renderer')) return
      const b = s.boards[boardId]
      if (!b?.strokes.length) return
      const p = rf.screenToFlowPosition({ x: e.clientX, y: e.clientY })
      const tol = 6 / rf.getViewport().zoom
      let hit: Stroke | undefined
      for (let i = b.strokes.length - 1; i >= 0; i--) {
        const st = b.strokes[i]
        // Strokes behind nodes are only picked where no node covers the point.
        if (st.behind && t.closest('.react-flow__node')) continue
        if (hitStrokeV2(st, p.x, p.y, tol)) {
          hit = st
          break
        }
      }
      if (!hit) {
        if (s.strokeSelection.length && t.closest('.react-flow__pane')) s.setStrokeSelection([])
        return
      }
      e.stopPropagation()
      e.preventDefault()
      const sel = e.shiftKey
        ? s.strokeSelection.includes(hit.id) ? s.strokeSelection.filter((x) => x !== hit!.id) : [...s.strokeSelection, hit.id]
        : s.strokeSelection.includes(hit.id) ? s.strokeSelection : [hit.id]
      if (s.selection.length) s.setSelection([])
      s.setStrokeSelection(sel)
      // Pressing on a stroke starts a move at once (the selection layer takes over).
      window.dispatchEvent(new CustomEvent('pb:stroke-press', { detail: { clientX: e.clientX, clientY: e.clientY, pointerId: e.pointerId } }))
    }
    host.addEventListener('pointerdown', down, true)
    return () => host.removeEventListener('pointerdown', down, true)
  }, [boardId, rf])

  // Keys for the stroke selection run before the canvas shortcuts.
  useEffect(() => {
    const k = (e: KeyboardEvent): void => {
      const s = useWorkspace.getState()
      if (!s.strokeSelection.length || isTypingTarget(e.target) || s.view !== 'board') return
      const mod = e.ctrlKey || e.metaKey
      const key = e.key.toLowerCase()
      const step = e.shiftKey ? 10 : 1
      let handled = true
      if (e.key === 'Delete' || e.key === 'Backspace') deleteSelectedStrokes()
      else if (mod && key === 'd') duplicateSelectedStrokes()
      else if (mod && key === 'c') void copySelectedStrokes()
      else if (mod && key === 'x') void copySelectedStrokes(true)
      else if ((mod && e.key === ']') || (!mod && e.key === ']')) reorderSelectedStrokes('front')
      else if ((mod && e.key === '[') || (!mod && e.key === '[')) reorderSelectedStrokes('back')
      else if (e.key === 'ArrowLeft') nudgeSelectedStrokes(-step, 0)
      else if (e.key === 'ArrowRight') nudgeSelectedStrokes(step, 0)
      else if (e.key === 'ArrowUp') nudgeSelectedStrokes(0, -step)
      else if (e.key === 'ArrowDown') nudgeSelectedStrokes(0, step)
      else if (e.key === 'Escape') s.setStrokeSelection([])
      else handled = false
      if (handled) {
        e.preventDefault()
        e.stopImmediatePropagation()
      }
    }
    window.addEventListener('keydown', k, true)
    return () => window.removeEventListener('keydown', k, true)
  }, [])

  const toFlow = (e: { clientX: number; clientY: number; pointerType?: string; pressure?: number }, snap = false): [number, number, number] => {
    const p = rf.screenToFlowPosition({ x: e.clientX, y: e.clientY })
    const pressure = e.pointerType === 'pen' && (e.pressure ?? 0) > 0 ? e.pressure! : 0.5
    let x = Math.round(p.x * 10) / 10
    let y = Math.round(p.y * 10) / 10
    if (snap && gridSnap) {
      x = Math.round(x / GRID) * GRID
      y = Math.round(y / GRID) * GRID
    }
    return [x, y, pressure]
  }

  const style = (): Pick<Stroke, 'color' | 'size' | 'opacity'> & Partial<Stroke> => {
    const s = useWorkspace.getState()
    const out: Pick<Stroke, 'color' | 'size' | 'opacity'> & Partial<Stroke> = { color: s.penColor, size: s.penSize, opacity: s.penOpacity }
    if (s.penDash !== 'solid') out.dash = s.penDash
    if (s.penFill && tool !== 'line' && tool !== 'arrow' && tool !== 'pen' && tool !== 'highlighter') out.fill = s.penFill
    if (s.penArrowStart && tool === 'arrow') out.arrowStart = true
    return out
  }

  const commit = (st: Stroke): void => {
    useWorkspace.getState().change(boardId, (bd) => {
      bd.strokes.push(st)
    })
  }

  const eraseAt = (e: React.PointerEvent): void => {
    const [x, y] = toFlow(e)
    const zoom = rf.getViewport().zoom
    const tol = 6 / zoom
    const s = useWorkspace.getState()
    const b = s.boards[boardId]
    if (s.eraserMode === 'partial') {
      const r = Math.max(6, s.penSize * 2) / zoom
      let changed = false
      const next: Stroke[] = []
      for (const st of b.strokes) {
        const parts = eraseSegment(st, x, y, r)
        if (parts) {
          changed = true
          next.push(...parts.filter((p) => p.points.length > 1))
        } else if (st.kind !== 'pen' && st.kind !== 'highlighter' && hitStrokeV2(st, x, y, tol)) changed = true
        else next.push(st)
      }
      if (changed) s.change(boardId, (d) => { d.strokes = next }, 'erase')
      return
    }
    const hit = b.strokes.filter((st) => hitStrokeV2(st, x, y, tol)).map((st) => st.id)
    if (hit.length) s.change(boardId, (d) => {
      d.strokes = d.strokes.filter((st) => !hit.includes(st.id))
    }, 'erase')
  }

  const finishPolygon = (pts: [number, number, number][]): void => {
    setPoly(null)
    setHover(null)
    if (pts.length >= 3) commit({ id: newId(), kind: 'polygon', points: pts, ...style() })
  }

  const screenOf = (x: number, y: number): { left: number; top: number } => ({ left: x * vp.zoom + vp.x, top: y * vp.zoom + vp.y })

  return (
    <>
      {(visible || drawing) && (
        <>
          <ViewportPortal>
            <StrokeLayer strokes={behind} className="pb-strokes-behind" />
          </ViewportPortal>
          <ViewportPortal>
            <StrokeLayer strokes={above} draft={draft} />
            {(lasso || poly) && (
              <svg className="pb-strokes pb-draw-guides" style={{ position: 'absolute', left: 0, top: 0, overflow: 'visible', pointerEvents: 'none' }}>
                {lasso && <path d={'M' + lasso.map((p) => p.join(' ')).join(' L') + ' Z'} className="pb-lasso" strokeWidth={1.5 / vp.zoom} strokeDasharray={`${5 / vp.zoom} ${4 / vp.zoom}`} />}
                {poly && (
                  <path
                    d={'M' + [...poly, ...(hover ? [[hover[0], hover[1], 0.5] as [number, number, number]] : [])].map((p) => `${p[0]} ${p[1]}`).join(' L')}
                    fill="none"
                    stroke={color}
                    strokeWidth={size}
                    strokeLinejoin="round"
                  />
                )}
              </svg>
            )}
          </ViewportPortal>
        </>
      )}
      {drawing && (
        <div
          className={`pb-draw-capture tool-${tool}`}
          onDoubleClick={() => {
            if (tool === 'polygon' && poly) finishPolygon(poly)
          }}
          onPointerDown={(e) => {
            if (e.button !== 0) return
            if (tool === 'text') {
              // Keep the browser from moving focus after this press, or the new text box blurs at once.
              e.preventDefault()
              const [x, y] = toFlow(e, true)
              setTextAt({ x, y })
              return
            }
            if (tool === 'polygon') {
              const p = toFlow(e, true)
              // A double click lands two pointer-downs on the same spot: don't add a duplicate point.
              setPoly((cur) => {
                const last = cur?.[cur.length - 1]
                if (last && Math.hypot(last[0] - p[0], last[1] - p[1]) < 2 / vp.zoom) return cur
                return [...(cur ?? []), p]
              })
              return
            }
            ;(e.target as HTMLElement).setPointerCapture(e.pointerId)
            pointerId.current = e.pointerId
            if (tool === 'eraser') {
              erasing.current = true
              eraseAt(e)
              return
            }
            if (tool === 'lasso') {
              const [x, y] = toFlow(e)
              lassoPath.current = [[x, y]]
              setLasso(lassoPath.current)
              return
            }
            const snap = BOX_TOOLS.includes(tool)
            const p = toFlow(e, snap)
            const base: Stroke = { id: newId(), kind: tool as Stroke['kind'], points: [p, p], ...style() }
            if (tool === 'stamp') {
              const ref = useWorkspace.getState().stampRef
              if (!ref) return
              base.stamp = ref
            }
            putDraft(base)
          }}
          onPointerMove={(e) => {
            if (tool === 'polygon' && poly) {
              const [x, y] = toFlow(e, true)
              setHover([x, y])
              return
            }
            if (pointerId.current !== e.pointerId) return
            if (erasing.current) return eraseAt(e)
            if (lassoPath.current) {
              const [x, y] = toFlow(e)
              const last = lassoPath.current[lassoPath.current.length - 1]
              if (Math.hypot(last[0] - x, last[1] - y) > 3 / vp.zoom) {
                lassoPath.current = [...lassoPath.current, [x, y]]
                setLasso(lassoPath.current)
              }
              return
            }
            const cur = draftRef.current
            if (!cur) return
            if (cur.kind === 'pen' || cur.kind === 'highlighter') {
              const p = toFlow(e)
              const last = cur.points[cur.points.length - 1]
              if (Math.hypot(last[0] - p[0], last[1] - p[1]) < 0.8 / rf.getViewport().zoom) return
              putDraft({ ...cur, points: [...cur.points, p] })
              return
            }
            let end = toFlow(e, true)
            const [x0, y0] = cur.points[0]
            if (e.shiftKey && cur.kind !== 'line' && cur.kind !== 'arrow') {
              const d = Math.max(Math.abs(end[0] - x0), Math.abs(end[1] - y0))
              end = [x0 + Math.sign(end[0] - x0 || 1) * d, y0 + Math.sign(end[1] - y0 || 1) * d, end[2]]
            } else if (e.shiftKey) {
              // Lines snap to 15 degree steps.
              const ang = Math.round(Math.atan2(end[1] - y0, end[0] - x0) / (Math.PI / 12)) * (Math.PI / 12)
              const len = Math.hypot(end[0] - x0, end[1] - y0)
              end = [x0 + Math.cos(ang) * len, y0 + Math.sin(ang) * len, end[2]]
            }
            putDraft({ ...cur, points: [cur.points[0], end] })
          }}
          onPointerCancel={(e) => {
            // The browser took the pointer away mid-stroke (a palm touch, a pen leaving range, a system gesture): end the
            // stroke the way a release does, but keep nothing of it, so the next stroke starts clean.
            if (pointerId.current !== e.pointerId) return
            pointerId.current = null
            if (erasing.current) {
              erasing.current = false
              useWorkspace.getState().sealHistory()
              return
            }
            if (lassoPath.current) {
              lassoPath.current = null
              setLasso(null)
              return
            }
            putDraft(null)
          }}
          onPointerUp={(e) => {
            if (pointerId.current !== e.pointerId) return
            pointerId.current = null
            if (erasing.current) {
              erasing.current = false
              useWorkspace.getState().sealHistory()
              return
            }
            if (lassoPath.current) {
              const path = lassoPath.current
              lassoPath.current = null
              setLasso(null)
              const s = useWorkspace.getState()
              const b = s.boards[boardId]
              if (!b || path.length < 3) return
              const map = nodeMap(b)
              const nodeIds = nodesInLasso(b.nodes.map((n) => ({ id: n.id, ...absoluteRect(b, n.id, map) })), path)
              const strokeIds = strokesInLasso(b.strokes, path)
              s.setTool('select')
              s.setSelection(nodeIds)
              s.setStrokeSelection(strokeIds)
              return
            }
            const d = draftRef.current
            putDraft(null)
            if (!d) return
            const [a, b] = [d.points[0], d.points[d.points.length - 1]]
            const tiny = Math.hypot(a[0] - b[0], a[1] - b[1]) < 2 && d.points.length < 4
            if (d.kind === 'stamp' && tiny) {
              // A click places a 64 x 64 stamp centred on the point.
              commit({ ...d, points: [[a[0] - 32, a[1] - 32, 0.5], [a[0] + 32, a[1] + 32, 0.5]] })
              return
            }
            if (tiny && d.kind !== 'pen') return
            if (d.kind === 'callout') {
              // The tail points down-left from the box by default; drag the last point to aim it.
              const x = Math.min(a[0], b[0])
              const y = Math.max(a[1], b[1])
              const tail: [number, number, number] = [x + Math.abs(b[0] - a[0]) * 0.2, y + Math.max(24, Math.abs(b[1] - a[1]) * 0.4), 0.5]
              commit({ ...d, points: [a, b, tail] })
              return
            }
            commit(d)
          }}
        />
      )}
      {tool === 'polygon' && poly && <PolygonKeys onEnter={() => finishPolygon(poly)} onEscape={() => setPoly(null)} />}
      {textAt && (
        <input
          className="pb-draw-text nodrag"
          autoFocus
          ref={(el) => {
            if (el) setTimeout(() => el.focus(), 0)
          }}
          style={{ ...screenOf(textAt.x, textAt.y), fontSize: useWorkspace.getState().penFontSize * vp.zoom, color }}
          placeholder="Type, then Enter"
          onKeyDown={(e) => {
            e.stopPropagation()
            if (e.key === 'Enter') e.currentTarget.blur()
            if (e.key === 'Escape') {
              e.currentTarget.value = ''
              e.currentTarget.blur()
            }
          }}
          onBlur={(e) => {
            const text = e.currentTarget.value.trim()
            const at = textAt
            setTextAt(null)
            if (!text) return
            const s = useWorkspace.getState()
            commit({ id: newId(), kind: 'text', points: [[at.x, at.y, 0.5]], color: s.penColor, size: 1, opacity: s.penOpacity, text, fontSize: s.penFontSize })
          }}
        />
      )}
    </>
  )
}

/** Enter finishes and Escape cancels a polygon, even when focus is elsewhere. */
function PolygonKeys({ onEnter, onEscape }: { onEnter(): void; onEscape(): void }): null {
  useEffect(() => {
    const k = (e: KeyboardEvent): void => {
      if (e.key === 'Enter') {
        e.preventDefault()
        e.stopImmediatePropagation()
        onEnter()
      } else if (e.key === 'Escape') {
        e.preventDefault()
        e.stopImmediatePropagation()
        onEscape()
      }
    }
    window.addEventListener('keydown', k, true)
    return () => window.removeEventListener('keydown', k, true)
  }, [onEnter, onEscape])
  return null
}
