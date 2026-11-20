import { useCallback, useEffect } from 'react'
import { X } from 'lucide-react'
import type { NodeRecord } from '@shared/model'
import { useWorkspace } from '../store/workspace'
import { getNodeDef } from '../nodes/registry'

export function FocusOverlay(): JSX.Element | null {
  const focusId = useWorkspace((s) => s.focusNodeId)
  const boardId = useWorkspace((s) => s.currentBoardId)
  const node = useWorkspace((s) => (s.focusNodeId && s.currentBoardId ? s.boards[s.currentBoardId]?.nodes.find((n) => n.id === s.focusNodeId) : undefined))
  const close = useCallback(() => {
    useWorkspace.getState().sealHistory()
    useWorkspace.getState().setFocus(null)
  }, [])
  useEffect(() => {
    if (!focusId) return
    const k = (e: KeyboardEvent): void => {
      if (e.key === 'Escape' && !document.querySelector('.pb-modal, .pb-taskpop, .pb-menu')) close()
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !(e.target as HTMLElement).closest('input, textarea, [contenteditable=true], .cm-editor')) {
        e.preventDefault()
        if (e.shiftKey) useWorkspace.getState().redo()
        else useWorkspace.getState().undo()
      }
    }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [focusId, close])
  useEffect(() => {
    if (focusId && !node) close()
  }, [focusId, node, close])
  if (!focusId || !node || !boardId) return null
  const def = getNodeDef(node.type)
  if (!def?.FocusEditor) return null
  const update = (fn: (d: any) => void, mergeKey?: string): void =>
    useWorkspace.getState().change(boardId, (b) => {
      const n = b.nodes.find((x) => x.id === node.id)
      if (n) fn(n.data)
    }, mergeKey)
  const updateNode = (fn: (n: NodeRecord) => void, mergeKey?: string): void =>
    useWorkspace.getState().change(boardId, (b) => {
      const n = b.nodes.find((x) => x.id === node.id)
      if (n) fn(n)
    }, mergeKey)
  const title = def.toText(node.data).split('\n')[0] || def.label
  return (
    <div className="pb-focus" role="dialog" aria-label={title}>
      <div className="pb-focus-head">
        <def.icon size={16} />
        <span className="pb-focus-title">{title}</span>
        <span className="pb-focus-kind">{def.label}</span>
        <button className="pb-icon-btn" title="Close (Esc)" onClick={close}>
          <X size={16} />
        </button>
      </div>
      <div className="pb-focus-body">
        <def.FocusEditor
          node={node}
          boardId={boardId}
          selected
          editing
          setEditing={() => {}}
          update={update}
          updateNode={updateNode}
          updateQuiet={(fn) => useWorkspace.getState().changeSilently(boardId, (b) => {
            const n = b.nodes.find((x) => x.id === node.id)
            if (n) fn(n)
          })}
          openFocus={() => {}}
        />
      </div>
    </div>
  )
}
