import { bucketOf, formatDue } from '@shared/taskLogic'
import type { TaskItem } from '@shared/tasks'
import { Bell, Flag } from 'lucide-react'

export function TaskChips({ task, now = new Date() }: { task: TaskItem; now?: Date }): JSX.Element | null {
  const bucket = bucketOf(task, now)
  if (!task.due && !task.priority && task.tags.length === 0 && !task.remind) return null
  return (
    <span className="pb-task-chips">
      {task.priority > 0 && (
        <span className={`pb-chip prio-${task.priority}`} title={['', 'Low', 'Medium', 'High'][task.priority] + ' priority'}>
          <Flag size={11} />
        </span>
      )}
      {task.due && <span className={`pb-chip due ${task.done ? '' : bucket}`}>{formatDue(task.due, now)}</span>}
      {task.remind && !task.done && (
        <span className="pb-chip" title={'Reminder ' + formatDue(task.remind, now)}>
          <Bell size={11} />
        </span>
      )}
      {task.tags.map((t) => (
        <span key={t} className="pb-chip tag">
          #{t}
        </span>
      ))}
    </span>
  )
}
