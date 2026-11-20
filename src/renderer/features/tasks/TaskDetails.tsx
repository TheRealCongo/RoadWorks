import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { format } from 'date-fns'
import type { TaskItem } from '@shared/tasks'
import { parseDue } from '@shared/taskLogic'
import { Flag, X, Bell, Calendar, Tag } from 'lucide-react'

export const PRIORITY_LABEL = ['None', 'Low', 'Medium', 'High'] as const

function toLocalInput(iso: string | undefined, allDayOk: boolean): { date: string; time: string } {
  if (!iso) return { date: '', time: '' }
  const p = parseDue(iso)
  if (!p) return { date: '', time: '' }
  return { date: format(p.date, 'yyyy-MM-dd'), time: p.allDay && allDayOk ? '' : format(p.date, 'HH:mm') }
}

function fromLocalInput(date: string, time: string): string | undefined {
  if (!date) return undefined
  if (!time) return date
  const [y, m, d] = date.split('-').map(Number)
  const [hh, mm] = time.split(':').map(Number)
  return new Date(y, m - 1, d, hh, mm).toISOString()
}

/** A task's due date, reminder, priority and tags: the popover's fields, and the Tasks page's TASK pane. */
export function TaskFields({ task, onChange }: { task: TaskItem; onChange(patch: Partial<TaskItem>): void }): JSX.Element {
  const due = toLocalInput(task.due, true)
  const rem = toLocalInput(task.remind, false)
  const [tagText, setTagText] = useState('')
  const addTag = (): void => {
    const t = tagText.trim().replace(/^#/, '').toLowerCase()
    if (t && !task.tags.includes(t)) onChange({ tags: [...task.tags, t] })
    setTagText('')
  }
  return (
    <>
      <label>
        <Calendar size={14} /> Due
      </label>
      <div className="pb-taskpop-row">
        <input type="date" value={due.date} onChange={(e) => onChange({ due: fromLocalInput(e.target.value, due.time) })} />
        <input type="time" value={due.time} disabled={!due.date} onChange={(e) => onChange({ due: fromLocalInput(due.date, e.target.value) })} />
        {task.due && (
          <button className="pb-icon-btn" title="Clear due date" onClick={() => onChange({ due: undefined })}>
            <X size={14} />
          </button>
        )}
      </div>
      <label>
        <Bell size={14} /> Reminder
      </label>
      <div className="pb-taskpop-row">
        <input type="date" value={rem.date} onChange={(e) => onChange({ remind: fromLocalInput(e.target.value, rem.time || '09:00') })} />
        <input type="time" value={rem.time} disabled={!rem.date} onChange={(e) => onChange({ remind: fromLocalInput(rem.date, e.target.value) })} />
        {task.remind && (
          <button className="pb-icon-btn" title="Clear reminder" onClick={() => onChange({ remind: undefined })}>
            <X size={14} />
          </button>
        )}
      </div>
      <label>
        <Flag size={14} /> Priority
      </label>
      <div className="pb-seg">
        {([0, 1, 2, 3] as const).map((p) => (
          <button key={p} className={`prio-${p} ${task.priority === p ? 'on' : ''}`} onClick={() => onChange({ priority: p })}>
            {PRIORITY_LABEL[p]}
          </button>
        ))}
      </div>
      <label>
        <Tag size={14} /> Tags
      </label>
      <div className="pb-taskpop-tags">
        {task.tags.map((t) => (
          <span key={t} className="pb-tag">
            #{t}
            <button title="Remove tag" onClick={() => onChange({ tags: task.tags.filter((x) => x !== t) })}>
              <X size={11} />
            </button>
          </span>
        ))}
        <input
          value={tagText}
          placeholder="Add tag"
          onChange={(e) => setTagText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ',' || e.key === ' ') {
              e.preventDefault()
              addTag()
            }
          }}
          onBlur={addTag}
        />
      </div>
    </>
  )
}

/** Popover to edit a task's due date, reminder, priority and tags. */
export function TaskDetails({
  task,
  anchor,
  onChange,
  onClose,
  onDelete
}: {
  task: TaskItem
  anchor: DOMRect
  onChange(patch: Partial<TaskItem>): void
  onClose(): void
  onDelete?(): void
}): JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const down = (e: MouseEvent): void => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose()
    }
    const key = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        onClose()
      }
    }
    window.addEventListener('mousedown', down, true)
    window.addEventListener('keydown', key, true)
    return () => {
      window.removeEventListener('mousedown', down, true)
      window.removeEventListener('keydown', key, true)
    }
  }, [onClose])
  const left = Math.min(anchor.left, window.innerWidth - 300)
  const top = anchor.bottom + 6 + 330 > window.innerHeight ? Math.max(8, anchor.top - 336) : anchor.bottom + 6
  return createPortal(
    <div className="pb-taskpop" ref={ref} style={{ left, top }} onKeyDown={(e) => e.stopPropagation()}>
      <div className="pb-taskpop-text">{task.text || 'Untitled task'}</div>
      <TaskFields task={task} onChange={onChange} />
      {onDelete && (
        <button className="pb-btn danger small" onClick={() => { onDelete(); onClose() }}>
          Delete task
        </button>
      )}
    </div>,
    document.body
  )
}
