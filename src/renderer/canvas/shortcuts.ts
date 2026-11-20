import { useWorkspace } from '../store/workspace'
import { useSettings } from '../store/settings'
import {
  addNodeOfType,
  deleteEdges,
  deleteSelection,
  duplicateSelection,
  fitAll,
  fitSelection,
  nudge,
  openNode,
  selectAll,
  toggleLock,
  ungroupSelection,
  wrapSelection,
  zOrder
} from './actions'
import { copySelection } from './clipboard'
import { focusEditingInput, pushPendingKey } from './pendingKeys'

export function isTypingTarget(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null
  if (!el) return false
  const tag = el.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable || !!el.closest?.('.cm-editor')
}

/** Canvas keyboard shortcuts. Returns true when handled. */
export function handleCanvasKey(e: KeyboardEvent, selectedEdges: string[]): boolean {
  const s = useWorkspace.getState()
  const mod = e.ctrlKey || e.metaKey
  const k = e.key.toLowerCase()

  if (e.key === 'Escape') {
    if (s.editingNodeId) s.setEditing(null)
    else if (s.tool !== 'select') s.setTool('select')
    else s.setSelection([])
    return true
  }
  if (isTypingTarget(e.target)) return false
  // A node just entered edit mode but its text box is not focused yet: keep the keystrokes for it.
  if (s.editingNodeId && !mod && !e.altKey && (e.key.length === 1 || e.key === 'Enter')) {
    pushPendingKey(e.key === 'Enter' ? '\n' : e.key)
    focusEditingInput(s.editingNodeId)
    return true
  }

  if (mod && k === 'z' && !e.shiftKey) return s.undo(), true
  if ((mod && k === 'y') || (mod && e.shiftKey && k === 'z')) return s.redo(), true
  if (mod && k === 'a') return selectAll(), true
  if (mod && k === 'd') return duplicateSelection(), true
  if (mod && k === 'c') return void copySelection(), true
  if (mod && k === 'x') return void copySelection(true), true
  if (mod && k === 'l') return toggleLock(), true
  if (mod && e.shiftKey && k === 'g') return ungroupSelection(), true
  if (mod && k === 'g') return wrapSelection('group'), true
  if (mod && e.shiftKey && k === 'f') return wrapSelection('frame'), true
  if (mod) return false

  if (e.key === 'Delete' || e.key === 'Backspace') {
    if (selectedEdges.length) deleteEdges(selectedEdges)
    deleteSelection()
    return true
  }
  if (e.key === 'Enter' && s.selection.length === 1) {
    const b = s.currentBoardId ? s.boards[s.currentBoardId] : null
    const n = b?.nodes.find((x) => x.id === s.selection[0])
    if (n) {
      e.preventDefault()
      openNode(n)
    }
    return true
  }
  const step = e.shiftKey ? 10 : 1
  if (e.key === 'ArrowLeft') return nudge(-step, 0), true
  if (e.key === 'ArrowRight') return nudge(step, 0), true
  if (e.key === 'ArrowUp') return nudge(0, -step), true
  if (e.key === 'ArrowDown') return nudge(0, step), true
  if (e.key === '1') return fitAll(), true
  if (e.key === '2') return fitSelection(), true
  if (e.key === ']') return zOrder('front'), true
  if (e.key === '[') return zOrder('back'), true
  if (k === 'g') {
    const st = useSettings.getState()
    void st.set({ gridSnap: !st.settings.gridSnap })
    return true
  }
  if (k === 'v') return s.setTool('select'), true
  if (k === 'p') return s.setTool('pen'), true
  if (k === 'h') return s.setTool('highlighter'), true
  if (k === 'e') return s.setTool('eraser'), true
  if (k === 'c') return s.setTool('comment'), true
  if (k === 'l' && e.shiftKey) return s.setTool('line'), true
  if (k === 'l') return s.setTool('lasso'), true
  if (k === 't' && e.shiftKey) return s.setTool('text'), true
  if (k === 'n') return addNodeOfType('note'), true
  if (k === 's') return addNodeOfType('sticky'), true
  if (k === 't') return addNodeOfType('todo'), true
  return false
}
