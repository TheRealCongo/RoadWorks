import { NodeToolbar, Position } from '@xyflow/react'
import { useState } from 'react'
import { useWorkspace } from '../store/workspace'
import { duplicateSelection, deleteSelection, toggleLock, setColor, zOrder, wrapSelection, openNode } from './actions'
import { ColorRow } from './menus'
import { Copy, Trash2, Lock, Unlock, ArrowUpToLine, Palette, Frame, Maximize2, LayoutGrid, AlignStartVertical, AlignStartHorizontal } from 'lucide-react'
import { runAlign } from '../features/arrange/arrangeActions'
import { useArrangePopover } from '../features/arrange/ArrangePopover'
import { getNodeDef } from '../nodes/registry'

export function SelectionToolbar({ boardId }: { boardId: string }): JSX.Element | null {
  const selection = useWorkspace((s) => s.selection)
  const editing = useWorkspace((s) => s.editingNodeId)
  const board = useWorkspace((s) => s.boards[boardId])
  const [colors, setColors] = useState(false)
  if (selection.length === 0 || editing) return null
  const recs = board.nodes.filter((n) => selection.includes(n.id))
  if (recs.length === 0) return null
  const locked = recs.every((n) => n.locked)
  const single = recs.length === 1 ? recs[0] : null
  const def = single ? getNodeDef(single.type) : null
  return (
    <NodeToolbar nodeId={selection} position={Position.Top} offset={12} className="pb-seltool" align="center">
      {single && def?.FocusEditor && (
        <button title="Open" onClick={() => openNode(single)}>
          <Maximize2 size={15} />
        </button>
      )}
      <div className="pb-seltool-pop">
        <button title="Color" onClick={() => setColors((v) => !v)} className={colors ? 'on' : ''}>
          <Palette size={15} />
        </button>
        {colors && (
          <div className="pb-seltool-popover">
            <ColorRow current={single?.color} onPick={(c) => { setColor(c); setColors(false) }} />
          </div>
        )}
      </div>
      <button title="Duplicate (Ctrl+D)" onClick={duplicateSelection}>
        <Copy size={15} />
      </button>
      <button title="Bring to front (])" onClick={() => zOrder('front')}>
        <ArrowUpToLine size={15} />
      </button>
      {recs.length >= 2 && (
        <>
          <button title="Align left" onClick={() => runAlign('left')}>
            <AlignStartVertical size={15} />
          </button>
          <button title="Align top" onClick={() => runAlign('top')}>
            <AlignStartHorizontal size={15} />
          </button>
        </>
      )}
      {(recs.length >= 2 || single?.type === 'frame') && (
        <button
          title="Arrange (Ctrl+Shift+L)"
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect()
            useArrangePopover.getState().show({ x: r.left, y: r.bottom + 6 })
          }}
        >
          <LayoutGrid size={15} />
        </button>
      )}
      <button title="Put in a frame (Ctrl+Shift+F)" onClick={() => wrapSelection('frame')}>
        <Frame size={15} />
      </button>
      <button title={locked ? 'Unlock (Ctrl+L)' : 'Lock (Ctrl+L)'} onClick={toggleLock}>
        {locked ? <Unlock size={15} /> : <Lock size={15} />}
      </button>
      <button title="Delete (Del)" className="danger" onClick={deleteSelection}>
        <Trash2 size={15} />
      </button>
    </NodeToolbar>
  )
}
