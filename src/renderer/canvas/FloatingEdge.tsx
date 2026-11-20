import { memo, useState } from 'react'
import {
  BaseEdge,
  EdgeLabelRenderer,
  getBezierPath,
  getSmoothStepPath,
  getStraightPath,
  Position,
  useInternalNode,
  type EdgeProps,
  type InternalNode
} from '@xyflow/react'
import type { RFEdge } from './toRF'
import { rectBorderPoint, type Rect } from './geometry'
import { updateEdge } from './actions'

function rectOf(n: InternalNode): Rect {
  return {
    x: n.internals.positionAbsolute.x,
    y: n.internals.positionAbsolute.y,
    w: n.measured.width ?? n.width ?? 0,
    h: n.measured.height ?? n.height ?? 0
  }
}

function sideOf(r: Rect, p: { x: number; y: number }): Position {
  const d = [
    [Math.abs(p.x - r.x), Position.Left],
    [Math.abs(p.x - (r.x + r.w)), Position.Right],
    [Math.abs(p.y - r.y), Position.Top],
    [Math.abs(p.y - (r.y + r.h)), Position.Bottom]
  ] as [number, Position][]
  d.sort((a, b) => a[0] - b[0])
  return d[0][1]
}

const DASH = { solid: undefined, dashed: '8 6', dotted: '2 5' }

function FloatingEdgeInner({ id, source, target, data, selected, markerEnd, markerStart }: EdgeProps<RFEdge>): JSX.Element | null {
  const s = useInternalNode(source)
  const t = useInternalNode(target)
  const [editing, setEditing] = useState(false)
  if (!s || !t || !data) return null
  const rec = data.rec
  const sr = rectOf(s)
  const tr = rectOf(t)
  const sp = rectBorderPoint(sr, tr.x + tr.w / 2, tr.y + tr.h / 2)
  const tp = rectBorderPoint(tr, sr.x + sr.w / 2, sr.y + sr.h / 2)
  const params = {
    sourceX: sp.x,
    sourceY: sp.y,
    targetX: tp.x,
    targetY: tp.y,
    sourcePosition: sideOf(sr, sp),
    targetPosition: sideOf(tr, tp)
  }
  const [path, lx, ly] =
    rec.style.curve === 'straight'
      ? getStraightPath(params)
      : rec.style.curve === 'step'
        ? getSmoothStepPath({ ...params, borderRadius: 10 })
        : getBezierPath(params)
  const color = rec.style.color ?? 'var(--pb-edge)'
  return (
    <>
      <BaseEdge
        id={id}
        path={path}
        markerEnd={markerEnd}
        markerStart={markerStart}
        interactionWidth={18}
        style={{
          stroke: selected ? 'var(--pb-selection)' : color,
          strokeWidth: rec.style.width + (selected ? 0.5 : 0),
          strokeDasharray: DASH[rec.style.line]
        }}
      />
      {(rec.label || editing) && (
        <EdgeLabelRenderer>
          <div
            className={`pb-edge-label nodrag nopan ${selected ? 'is-selected' : ''}`}
            style={{ transform: `translate(-50%, -50%) translate(${lx}px, ${ly}px)` }}
            onDoubleClick={() => setEditing(true)}
          >
            {editing ? (
              <input
                autoFocus
                defaultValue={rec.label ?? ''}
                placeholder="Label"
                onBlur={(e) => {
                  const v = e.currentTarget.value.trim()
                  updateEdge(id, (ed) => {
                    if (v) ed.label = v
                    else delete ed.label
                  })
                  setEditing(false)
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === 'Escape') (e.currentTarget as HTMLInputElement).blur()
                  e.stopPropagation()
                }}
              />
            ) : (
              rec.label
            )}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  )
}

export const FloatingEdge = memo(FloatingEdgeInner)

/** Opens the label editor for an edge (double-click on the edge path). */
export function startEdgeLabelEdit(id: string): void {
  updateEdge(id, (e) => {
    if (!e.label) e.label = 'Label'
  })
}
