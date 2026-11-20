import { useRef, useState } from 'react'
import { ListTodo, Plus, GripVertical, MoreHorizontal, Eye, EyeOff } from 'lucide-react'
import { newId } from '@shared/ids'
import { newTaskItem, normalizeTask, type TaskItem } from '@shared/tasks'
import { parseQuickAdd } from '@shared/taskLogic'
import { registerNode } from '../registry'
import { NODE_DEFAULTS } from '@shared/nodeDefaults'
import { LiveInput } from '../../ui/LiveInput'
import type { NodeViewProps } from '../types'
import { TaskDetails } from '../../features/tasks/TaskDetails'
import { TaskChips } from '../../features/tasks/TaskChips'

interface TodoData {
  title: string
  items: TaskItem[]
  hideDone: boolean
}

export function applyTaskPatch(t: TaskItem, p: Partial<TaskItem>): void {
  Object.assign(t, p)
  if (p.done === true) t.doneAt = new Date().toISOString()
  if (p.done === false) delete t.doneAt
  for (const k of Object.keys(p) as (keyof TaskItem)[]) if (p[k] === undefined) delete t[k]
}

function TodoView({ node, update }: NodeViewProps<TodoData>): JSX.Element {
  const d = node.data
  const [details, setDetails] = useState<{ id: string; rect: DOMRect } | null>(null)
  const [draft, setDraft] = useState('')
  const inputs = useRef(new Map<string, HTMLInputElement>())
  const dragId = useRef<string | null>(null)
  const items = d.hideDone ? d.items.filter((t) => !t.done) : d.items
  const doneCount = d.items.filter((t) => t.done).length

  const patch = (id: string, p: Partial<TaskItem>, key?: string): void =>
    update((x) => {
      const t = x.items.find((i) => i.id === id)
      if (t) applyTaskPatch(t, p)
    }, key)

  const addFromDraft = (): void => {
    const text = draft.trim()
    if (!text) return
    const q = parseQuickAdd(text, new Date())
    const t: TaskItem = { ...newTaskItem(newId(), q.text || text), priority: q.priority, tags: q.tags }
    if (q.due) t.due = q.due
    if (q.remind) t.remind = q.remind
    update((x) => { x.items.push(t) })
    setDraft('')
  }

  const detailTask = details ? d.items.find((t) => t.id === details.id) : null
  return (
    <div className="pb-todo">
      <div className="pb-todo-head">
        <LiveInput
          className="pb-todo-title nodrag"
          value={d.title}
          placeholder="Checklist"
          onValue={(v) => update((x) => { x.title = v }, 'title:' + node.id)}
          onKeyDown={(e) => e.stopPropagation()}
        />
        <span className="pb-todo-count">
          {doneCount}/{d.items.length}
        </span>
        <button className="pb-icon-btn nodrag" title={d.hideDone ? 'Show done' : 'Hide done'} onClick={() => update((x) => { x.hideDone = !x.hideDone })}>
          {d.hideDone ? <Eye size={14} /> : <EyeOff size={14} />}
        </button>
      </div>
      {d.items.length > 0 && (
        <div className="pb-todo-progress">
          <span style={{ width: `${(doneCount / d.items.length) * 100}%` }} />
        </div>
      )}
      <div className="pb-todo-list nowheel">
        {items.map((t) => (
          <div
            key={t.id}
            className={`pb-todo-item ${t.done ? 'done' : ''}`}
            data-task-id={t.id}
            onDragOver={(e) => {
              if (dragId.current) e.preventDefault()
            }}
            onDrop={(e) => {
              const from = dragId.current
              dragId.current = null
              if (!from || from === t.id) return
              e.preventDefault()
              e.stopPropagation()
              update((x) => {
                const i = x.items.findIndex((y) => y.id === from)
                const [it] = x.items.splice(i, 1)
                const j = x.items.findIndex((y) => y.id === t.id)
                x.items.splice(j, 0, it)
              })
            }}
          >
            <span
              className="pb-grip nodrag"
              draggable
              onDragStart={(e) => {
                dragId.current = t.id
                e.dataTransfer.setData('application/x-planboard-task', t.id)
                e.dataTransfer.effectAllowed = 'move'
              }}
            >
              <GripVertical size={12} />
            </span>
            <input type="checkbox" className="nodrag pb-check" checked={t.done} onChange={(e) => patch(t.id, { done: e.target.checked })} />
            <div className="pb-todo-main">
              <LiveInput
                ref={(el) => {
                  if (el) inputs.current.set(t.id, el)
                  else inputs.current.delete(t.id)
                }}
                className="pb-todo-text nodrag"
                value={t.text}
                placeholder="Task"
                onValue={(v) => patch(t.id, { text: v }, 'text:' + t.id)}
                onKeyDown={(e) => {
                  e.stopPropagation()
                  if (e.key === 'Enter') {
                    const id = newId()
                    update((x) => {
                      const i = x.items.findIndex((y) => y.id === t.id)
                      x.items.splice(i + 1, 0, newTaskItem(id))
                    })
                    setTimeout(() => inputs.current.get(id)?.focus(), 0)
                  } else if (e.key === 'Backspace' && t.text === '') {
                    e.preventDefault()
                    const i = d.items.findIndex((y) => y.id === t.id)
                    const prev = d.items[i - 1]
                    update((x) => { x.items = x.items.filter((y) => y.id !== t.id) })
                    if (prev) setTimeout(() => inputs.current.get(prev.id)?.focus(), 0)
                  }
                }}
              />
              <TaskChips task={t} />
            </div>
            <button
              className="pb-icon-btn nodrag pb-todo-more"
              title="Due date, priority, tags"
              onClick={(e) => setDetails({ id: t.id, rect: (e.currentTarget as HTMLElement).getBoundingClientRect() })}
            >
              <MoreHorizontal size={14} />
            </button>
          </div>
        ))}
        {items.length === 0 && d.items.length > 0 && <div className="pb-todo-alldone">All done.</div>}
      </div>
      <div className="pb-todo-add nodrag">
        <Plus size={14} />
        <input
          value={draft}
          placeholder="Add a task, e.g. Fix spawn #release fri 5pm !high"
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            e.stopPropagation()
            if (e.key === 'Enter') addFromDraft()
          }}
        />
      </div>
      {details && detailTask && (
        <TaskDetails
          task={detailTask}
          anchor={details.rect}
          onChange={(p) => patch(detailTask.id, p)}
          onClose={() => setDetails(null)}
          onDelete={() => update((x) => { x.items = x.items.filter((y) => y.id !== detailTask.id) })}
        />
      )}
    </div>
  )
}

registerNode<TodoData>({
  type: 'todo',
  label: 'Checklist',
  icon: ListTodo,
  category: 'tasks',
  description: 'Tasks with due dates, priorities, tags and reminders. They show up in the Tasks view.',
  defaultSize: { w: 320, h: 300 },
  minSize: { w: 220, h: 140 },
  dataVersion: 1,
  editable: false,
  createData: NODE_DEFAULTS.todo as () => TodoData,
  Component: TodoView,
  toText: (d) => [d.title || 'Checklist', ...d.items.map((t) => (t.done ? '[x] ' : '[ ] ') + t.text)].join('\n'),
  tasks: (d) => d.items,
  setTask: (d, id, p) => {
    const t = d.items.find((x) => x.id === id)
    if (t) applyTaskPatch(t, p)
  },
  migrate: (d) => ({ title: d?.title ?? '', hideDone: !!d?.hideDone, items: Array.isArray(d?.items) ? d.items.map(normalizeTask) : [] })
})
