import { useMemo, useState } from 'react'
import { create } from 'zustand'
import { parseQuickAdd, formatDue } from '@shared/taskLogic'
import { Modal } from '../../ui/dialogs'
import { addToInbox } from './inbox'
import { notify } from '../../store/notices'
import { useWorkspace } from '../../store/workspace'
import { Flag, Bell, Calendar } from 'lucide-react'

export const useQuickAddTask = create<{ open: boolean; show(): void; hide(): void }>((set) => ({
  open: false,
  show: () => set({ open: true }),
  hide: () => set({ open: false })
}))

export function QuickAddTask(): JSX.Element | null {
  const { open, hide } = useQuickAddTask()
  const [text, setText] = useState('')
  const parsed = useMemo(() => (text.trim() ? parseQuickAdd(text, new Date()) : null), [text])
  if (!open) return null
  const submit = (): void => {
    if (!parsed || !(parsed.text || text.trim())) return
    const loc = addToInbox({ text: parsed.text || text.trim(), priority: parsed.priority, tags: parsed.tags, due: parsed.due, remind: parsed.remind })
    setText('')
    hide()
    notify('ok', 'Added to Inbox.', { label: 'Show', run: () => useWorkspace.getState().revealNode(loc.boardId, loc.nodeId) })
  }
  return (
    <Modal title="Quick add task" onClose={hide}>
      <form onSubmit={(e) => { e.preventDefault(); submit() }}>
        <input
          autoFocus
          className="pb-quicktask-input"
          value={text}
          placeholder="Fix vehicle spawn !high #release fri 5pm remind 30m before"
          onChange={(e) => setText(e.target.value)}
        />
        <div className="pb-quicktask-preview">
          {parsed ? (
            <>
              <span className="text">{parsed.text || '…'}</span>
              {parsed.due && (
                <span className="pb-chip">
                  <Calendar size={11} /> {formatDue(parsed.due, new Date())}
                </span>
              )}
              {parsed.priority > 0 && (
                <span className={`pb-chip prio-${parsed.priority}`}>
                  <Flag size={11} /> {['', 'Low', 'Medium', 'High'][parsed.priority]}
                </span>
              )}
              {parsed.remind && (
                <span className="pb-chip">
                  <Bell size={11} /> {formatDue(parsed.remind, new Date())}
                </span>
              )}
              {parsed.tags.map((t) => (
                <span key={t} className="pb-chip tag">#{t}</span>
              ))}
            </>
          ) : (
            <span className="hint">Use !high, #tag, dates like “tomorrow 9am” or “next fri”, and “remind 1h before”.</span>
          )}
        </div>
        <div className="pb-modal-actions">
          <button type="button" onClick={hide}>Cancel</button>
          <button type="submit" className="primary" disabled={!parsed}>Add to Inbox</button>
        </div>
      </form>
    </Modal>
  )
}
