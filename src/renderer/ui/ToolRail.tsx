import { useState } from 'react'
import { MousePointer2, Shapes, FileText, StickyNote, ListTodo, Heading, Frame, LayoutGrid, Image, LayoutGrid as Grid, Plus, MessageSquarePlus, Lasso } from 'lucide-react'
import { useWorkspace, type Tool } from '../store/workspace'
import { addBoardPortal, addNodeOfType } from '../canvas/actions'
import { allNodeDefs, CATEGORY_LABELS } from '../nodes/registry'
import { runCommand } from '../features/palette/commands'
import { SHAPE_TOOLS, TOOL_INFO } from '../features/draw/toolInfo'

const PEN_COLORS = ['#f2c14e', '#e5605a', '#5fbf8a', '#4fb3c9', '#6f8fe8', '#b27ae0', '#e8eaee', '#1d2125']
const PEN_SIZES = [2, 4, 8, 14]

function RailButton({ on, title, onClick, children, dragType }: { on?: boolean; title: string; onClick(): void; children: React.ReactNode; dragType?: string }): JSX.Element {
  return (
    <button
      className={`pb-rail-btn ${on ? 'on' : ''}`}
      title={title}
      aria-label={title}
      onClick={onClick}
      draggable={!!dragType}
      onDragStart={(e) => {
        if (!dragType) return
        e.dataTransfer.setData('application/x-planboard-node', dragType)
        e.dataTransfer.effectAllowed = 'copy'
      }}
    >
      {children}
    </button>
  )
}

export function ToolRail(): JSX.Element {
  const tool = useWorkspace((s) => s.tool)
  const color = useWorkspace((s) => s.penColor)
  const size = useWorkspace((s) => s.penSize)
  const [shapes, setShapes] = useState(false)
  const [more, setMore] = useState(false)
  const set = (t: Tool) => () => {
    useWorkspace.getState().setTool(tool === t && t !== 'select' ? 'select' : t)
    setShapes(false)
  }
  const shapeTools: { t: Tool; label: string }[] = SHAPE_TOOLS.map((t) => ({
    t,
    label: t === 'line' ? 'Line (Shift+L)' : t === 'polygon' ? 'Polygon (click points, double-click to finish)' : TOOL_INFO[t]!.name
  }))
  const shapeOn = shapeTools.some((x) => x.t === tool)
  // The Shapes button carries the armed shape's icon, so the armed tool is visible even with the flyout closed.
  const ShapesIcon = (shapeOn && TOOL_INFO[tool]?.Icon) || Shapes
  const railIcon = (t: Tool, size: number): JSX.Element | null => {
    const Icon = TOOL_INFO[t]?.Icon
    return Icon ? <Icon size={size} /> : null
  }
  const drawing = tool !== 'select'
  return (
    <div className="pb-rail" role="toolbar" aria-label="Tools">
      <RailButton on={tool === 'select'} title="Select (V)" onClick={set('select')}>
        <MousePointer2 size={17} />
      </RailButton>
      <RailButton on={tool === 'pen'} title="Pen (P)" onClick={set('pen')}>
        {railIcon('pen', 17)}
      </RailButton>
      <RailButton on={tool === 'highlighter'} title="Highlighter (H)" onClick={set('highlighter')}>
        {railIcon('highlighter', 17)}
      </RailButton>
      <div className="pb-rail-pop">
        <RailButton on={shapeOn || shapes} title="Shapes" onClick={() => setShapes((v) => !v)}>
          <ShapesIcon size={17} />
        </RailButton>
        {shapes && (
          <div className="pb-rail-flyout">
            {shapeTools.map((x) => (
              <RailButton key={x.t} on={tool === x.t} title={x.label} onClick={set(x.t)}>
                {railIcon(x.t, 16)}
              </RailButton>
            ))}
          </div>
        )}
      </div>
      <RailButton on={tool === 'text'} title="Text (Shift+T)" onClick={set('text')}>
        {railIcon('text', 17)}
      </RailButton>
      <RailButton on={tool === 'lasso'} title="Lasso select (L)" onClick={set('lasso')}>
        <Lasso size={17} />
      </RailButton>
      <RailButton on={tool === 'eraser'} title="Eraser (E)" onClick={set('eraser')}>
        {railIcon('eraser', 17)}
      </RailButton>
      <RailButton on={tool === 'comment'} title="Comment (C)" onClick={set('comment')}>
        <MessageSquarePlus size={17} />
      </RailButton>
      <div className="pb-rail-sep" />
      <RailButton title="Note (N)" onClick={() => addNodeOfType('note')} dragType="note">
        <FileText size={17} />
      </RailButton>
      <RailButton title="Sticky note (S)" onClick={() => addNodeOfType('sticky')} dragType="sticky">
        <StickyNote size={17} />
      </RailButton>
      <RailButton title="Checklist (T)" onClick={() => addNodeOfType('todo')} dragType="todo">
        <ListTodo size={17} />
      </RailButton>
      <RailButton title="Title" onClick={() => addNodeOfType('title')} dragType="title">
        <Heading size={17} />
      </RailButton>
      <RailButton title="Image or file" onClick={() => runCommand('insert.files')}>
        <Image size={17} />
      </RailButton>
      <RailButton title="Frame" onClick={() => addNodeOfType('frame')} dragType="frame">
        <Frame size={17} />
      </RailButton>
      <RailButton title="Board inside this board" onClick={() => addBoardPortal()}>
        <LayoutGrid size={17} />
      </RailButton>
      <div className="pb-rail-pop">
        <RailButton on={more} title="All node types" onClick={() => setMore((v) => !v)}>
          <Plus size={17} />
        </RailButton>
        {more && (
          <div className="pb-node-grid" onMouseLeave={() => setMore(false)}>
            {(Object.keys(CATEGORY_LABELS) as (keyof typeof CATEGORY_LABELS)[]).map((cat) => {
              const defs = allNodeDefs().filter((d) => d.category === cat && !d.hidden)
              if (!defs.length) return null
              return (
                <div key={cat} className="pb-node-grid-cat">
                  <div className="pb-node-grid-head">{CATEGORY_LABELS[cat]}</div>
                  <div className="pb-node-grid-items">
                    {defs.map((d) => (
                      <button
                        key={d.type}
                        title={d.description}
                        draggable
                        onDragStart={(e) => {
                          e.dataTransfer.setData('application/x-planboard-node', d.type)
                          e.dataTransfer.effectAllowed = 'copy'
                        }}
                        onClick={() => {
                          setMore(false)
                          addNodeOfType(d.type)
                        }}
                      >
                        <d.icon size={18} />
                        <span>{d.label}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>
      <span hidden>
        <Grid />
      </span>
    </div>
  )
}
