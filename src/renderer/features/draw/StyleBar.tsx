import type { Stroke } from '@shared/model'
import { useShallow } from 'zustand/react/shallow'
import { useWorkspace } from '../../store/workspace'
import { isDrawTool } from '../../canvas/DrawingLayer'
import { updateSelectedStrokes, reorderSelectedStrokes, deleteSelectedStrokes } from './strokeActions'
import { ArrowLeftToLine, Layers, BringToFront, SendToBack, Trash2 } from 'lucide-react'
import { TOOL_INFO } from './toolInfo'

export const PEN_COLORS = ['#f2c14e', '#e5605a', '#5fbf8a', '#4fb3c9', '#6f8fe8', '#b27ae0', '#e8eaee', '#1d2125']
const WIDTHS = [2, 4, 8, 14]
const FONT_SIZES = [14, 20, 28, 40, 64]
const BOXED = new Set(['rect', 'ellipse', 'diamond', 'triangle', 'star', 'hexagon', 'polygon', 'callout'])

/** 35% tint of a #rrggbb colour as #rrggbbaa. */
export function tint(color: string): string {
  return /^#[0-9a-f]{6}$/i.test(color) ? color + '59' : color
}

/**
 * Colour, width, fill, dash, opacity, arrows, font size and layer for the active drawing tool, or for
 * the selected strokes (then every change is one undo step).
 */
export function StyleBar(): JSX.Element | null {
  const tool = useWorkspace((s) => s.tool)
  const sel = useWorkspace((s) => s.strokeSelection)
  const boardId = useWorkspace((s) => s.currentBoardId)
  const allStrokes = useWorkspace((s) => (boardId ? s.boards[boardId]?.strokes : undefined))
  const selected = (allStrokes ?? []).filter((x) => sel.includes(x.id))
  const st = useWorkspace(
    useShallow((s) => ({
      penColor: s.penColor, penSize: s.penSize, penFill: s.penFill, penDash: s.penDash, penOpacity: s.penOpacity,
      penFontSize: s.penFontSize, penArrowStart: s.penArrowStart, eraserMode: s.eraserMode, setPen: s.setPen, setDrawStyle: s.setDrawStyle
    }))
  )
  const editing = sel.length > 0
  if (!editing && !isDrawTool(tool)) return null
  if (!editing && tool === 'lasso') return null

  const first: Partial<Stroke> = editing ? selected[0] ?? {} : { color: st.penColor, size: st.penSize, fill: st.penFill, dash: st.penDash, opacity: st.penOpacity, fontSize: st.penFontSize, arrowStart: st.penArrowStart }
  const kinds = new Set(editing ? selected.map((s) => s.kind) : [tool])
  const anyBoxed = [...kinds].some((k) => BOXED.has(k))
  const anyArrow = kinds.has('arrow')
  const anyText = kinds.has('text')
  const anyLine = [...kinds].some((k) => k !== 'text' && k !== 'stamp')

  const apply = (patch: Partial<Stroke>, defaults: Parameters<typeof st.setDrawStyle>[0] & { color?: string; size?: number }): void => {
    if (editing) {
      updateSelectedStrokes((s) => {
        const next = { ...s, ...patch }
        for (const [k, v] of Object.entries(patch)) if (v === undefined || v === null) delete (next as Record<string, unknown>)[k]
        return next
      }, 'stroke-style')
      useWorkspace.getState().sealHistory()
    } else {
      const { color, size, ...rest } = defaults
      if (color !== undefined || size !== undefined) st.setPen(color, size)
      if (Object.keys(rest).length) st.setDrawStyle(rest)
    }
  }

  // While strokes are selected the bar edits those strokes, so it names no tool. Otherwise it starts with the armed one.
  const info = editing ? undefined : TOOL_INFO[tool]
  const toolLabel = info ? (
    <span className="pb-stylebar-tool">
      <info.Icon size={14} />
      {info.name}
    </span>
  ) : null

  if (!editing && tool === 'eraser') {
    return (
      <div className="pb-stylebar nodrag" role="toolbar" aria-label="Eraser">
        {toolLabel}
        <div className="pb-seg">
          <button className={st.eraserMode === 'stroke' ? 'on' : ''} onClick={() => st.setDrawStyle({ eraserMode: 'stroke' })}>Whole strokes</button>
          <button className={st.eraserMode === 'partial' ? 'on' : ''} onClick={() => st.setDrawStyle({ eraserMode: 'partial' })}>Partial</button>
        </div>
      </div>
    )
  }

  return (
    <div className="pb-stylebar nodrag" role="toolbar" aria-label={editing ? 'Selected strokes' : 'Drawing style'} onPointerDown={(e) => e.stopPropagation()}>
      {toolLabel}
      <div className="pb-stylebar-colors">
        {PEN_COLORS.map((c) => (
          <button key={c} className={`pb-swatch ${first.color === c ? 'on' : ''}`} style={{ background: c }} title={c} aria-label={`Colour ${c}`} onClick={() => apply({ color: c }, { color: c })} />
        ))}
      </div>
      {anyLine && (
        <div className="pb-seg" aria-label="Width">
          {WIDTHS.map((w) => (
            <button key={w} className={first.size === w ? 'on' : ''} title={`${w}px`} onClick={() => apply({ size: w }, { size: w })}>
              <span className="pb-width-dot" style={{ width: Math.min(14, w + 2), height: Math.min(14, w + 2) }} />
            </button>
          ))}
        </div>
      )}
      {anyBoxed && (
        <div className="pb-seg" aria-label="Fill">
          <button className={!first.fill ? 'on' : ''} title="No fill" onClick={() => apply({ fill: null }, { penFill: null })}>None</button>
          <button className={first.fill && first.fill === first.color ? 'on' : ''} title="Solid fill" onClick={() => apply({ fill: first.color }, { penFill: st.penColor })}>Solid</button>
          <button className={first.fill && first.fill !== first.color ? 'on' : ''} title="Tinted fill" onClick={() => apply({ fill: tint(first.color ?? st.penColor) }, { penFill: tint(st.penColor) })}>Tint</button>
        </div>
      )}
      {anyLine && (
        <div className="pb-seg" aria-label="Line style">
          {(['solid', 'dashed', 'dotted'] as const).map((d) => (
            <button key={d} className={(first.dash ?? 'solid') === d ? 'on' : ''} title={d} onClick={() => apply({ dash: d === 'solid' ? undefined : d }, { penDash: d })}>
              <svg width="22" height="6" aria-hidden><line x1="1" y1="3" x2="21" y2="3" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeDasharray={d === 'dashed' ? '6 4' : d === 'dotted' ? '0.1 4' : undefined} /></svg>
            </button>
          ))}
        </div>
      )}
      {anyArrow && (
        <button className={`pb-icon-btn ${first.arrowStart ? 'on' : ''}`} title="Arrow at the start too" onClick={() => apply({ arrowStart: !first.arrowStart || undefined }, { penArrowStart: !st.penArrowStart })}>
          <ArrowLeftToLine size={15} />
        </button>
      )}
      {anyText && (
        <select value={first.fontSize ?? 20} aria-label="Font size" onChange={(e) => apply({ fontSize: Number(e.target.value) }, { penFontSize: Number(e.target.value) })}>
          {FONT_SIZES.map((f) => (
            <option key={f} value={f}>{f}px</option>
          ))}
        </select>
      )}
      <label className="pb-stylebar-opacity" title="Opacity">
        <input type="range" min={0.1} max={1} step={0.05} value={first.opacity ?? 1} onChange={(e) => apply({ opacity: Number(e.target.value) }, { penOpacity: Number(e.target.value) })} />
      </label>
      {editing && (
        <>
          <span className="pb-stylebar-sep" />
          <button className={`pb-icon-btn ${selected.every((s) => s.behind) ? 'on' : ''}`} title="Behind nodes" aria-pressed={selected.every((s) => s.behind)} onClick={() => apply({ behind: selected.every((s) => s.behind) ? undefined : true }, {})}>
            <Layers size={15} />
          </button>
          <button className="pb-icon-btn" title="Bring forward (])" onClick={() => reorderSelectedStrokes('front')}>
            <BringToFront size={15} />
          </button>
          <button className="pb-icon-btn" title="Send backward ([)" onClick={() => reorderSelectedStrokes('back')}>
            <SendToBack size={15} />
          </button>
          <button className="pb-icon-btn danger" title="Delete (Del)" onClick={deleteSelectedStrokes}>
            <Trash2 size={15} />
          </button>
        </>
      )}
    </div>
  )
}
