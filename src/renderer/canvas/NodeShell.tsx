import { memo, useCallback } from 'react'
import { Handle, NodeResizer, Position, useStore, type NodeProps } from '@xyflow/react'
import type { NodeRecord } from '@shared/model'
import { getNodeDef, CATEGORY_TOKEN } from '../nodes/registry'
import { useWorkspace } from '../store/workspace'
import type { RFNode } from './toRF'
import { HelpCircle, Lock, AlertTriangle } from 'lucide-react'
import { ErrorBoundary } from '../ui/ErrorBoundary'

const lowZoomSelector = (s: { transform: [number, number, number] }): boolean => s.transform[2] < 0.4
const flashSelector = (id: string) => (s: { reveal: { nodeId: string; seq: number } | null }) =>
  s.reveal?.nodeId === id ? s.reveal.seq : 0

function NodeShellInner({ id, data, selected }: NodeProps<RFNode>): JSX.Element {
  const { rec, boardId, dim } = data
  const def = getNodeDef(rec.type)
  const editing = useWorkspace((s) => s.editingNodeId === id)
  const lowDetail = useStore(lowZoomSelector)
  const flash = useWorkspace(flashSelector(id))
  const exporting = useWorkspace((s) => s.exporting)

  const update = useCallback(
    (fn: (d: any) => void, mergeKey?: string) =>
      useWorkspace.getState().change(
        boardId,
        (b) => {
          const n = b.nodes.find((x) => x.id === id)
          if (n) fn(n.data)
        },
        mergeKey
      ),
    [boardId, id]
  )
  const updateNode = useCallback(
    (fn: (n: NodeRecord) => void, mergeKey?: string) =>
      useWorkspace.getState().change(
        boardId,
        (b) => {
          const n = b.nodes.find((x) => x.id === id)
          if (n) fn(n)
        },
        mergeKey
      ),
    [boardId, id]
  )
  const updateQuiet = useCallback(
    (fn: (n: NodeRecord) => void) =>
      useWorkspace.getState().changeSilently(boardId, (b) => {
        const n = b.nodes.find((x) => x.id === id)
        if (n) fn(n)
      }),
    [boardId, id]
  )
  const setEditing = useCallback((on: boolean) => useWorkspace.getState().setEditing(on ? id : null), [id])
  const openFocus = useCallback(() => useWorkspace.getState().setFocus(id), [id])


  if (!def) {
    return (
      <div className="pb-node pb-node-unknown">
        <HelpCircle size={18} />
        <span>Unknown node type “{rec.type}”. It was made by a newer version of RoadWorks.</span>
      </div>
    )
  }

  const Icon = def.icon
  const style = {
    '--cat': CATEGORY_TOKEN[def.category],
    ...(rec.color ? { '--node-tint': rec.color } : {})
  } as React.CSSProperties
  const cls = [
    'pb-node',
    `pb-node-${rec.type}`,
    def.bare ? 'bare' : 'card',
    selected ? 'is-selected' : '',
    editing ? 'is-editing' : '',
    dim ? 'is-dim' : '',
    rec.color ? 'has-tint' : '',
    flash ? 'is-flash' : ''
  ]
    .filter(Boolean)
    .join(' ')

  const showDetail = exporting || !lowDetail || editing || def.bare
  return (
    <div className={cls} style={style} key={flash || undefined}>
      <NodeResizer
        isVisible={selected && !rec.locked && !editing}
        minWidth={def.minSize?.w ?? 60}
        minHeight={def.minSize?.h ?? 32}
        keepAspectRatio={def.keepAspect}
        lineClassName="pb-resize-line"
        handleClassName="pb-resize-handle"
        onResizeEnd={(_e, p) =>
          updateNode((n) => {
            n.x = Math.round(p.x)
            n.y = Math.round(p.y)
            n.w = Math.round(p.width)
            n.h = Math.round(p.height)
          })
        }
      />
      {(['top', 'right', 'bottom', 'left'] as const).map((side) => (
        <Handle
          key={side}
          id={side}
          type="source"
          position={side as Position}
          className="pb-handle"
          isConnectable={!editing}
        />
      ))}
      {rec.locked && selected && (
        <span className="pb-node-lock" title="Locked">
          <Lock size={12} />
        </span>
      )}
      <div className={`pb-node-body ${editing ? 'nodrag nowheel nopan' : ''}`}>
        {showDetail ? (
          <ErrorBoundary
            resetKey={rec.data}
            fallback={(err) => (
              <div className="pb-node-error">
                <AlertTriangle size={16} />
                <span>This {def.label.toLowerCase()} could not be shown: {err.message}</span>
              </div>
            )}
          >
            <def.Component
              node={rec}
              boardId={boardId}
              selected={!!selected}
              editing={editing}
              setEditing={setEditing}
              update={update}
              updateNode={updateNode}
              updateQuiet={updateQuiet}
              openFocus={openFocus}
            />
          </ErrorBoundary>
        ) : (
          <div className="pb-lod">
            <Icon size={28} strokeWidth={1.5} />
            <span>{def.toText(rec.data).split('\n')[0] || def.label}</span>
          </div>
        )}
      </div>
    </div>
  )
}

export const NodeShell = memo(NodeShellInner, (a, b) => a.data === b.data && a.selected === b.selected)
