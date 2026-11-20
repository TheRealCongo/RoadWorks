import { useEffect, useRef } from 'react'
import { remindersFrom } from '@shared/taskLogic'
import { useAllTasks } from './useTasks'
import { useWorkspace } from '../../store/workspace'
import { notify } from '../../store/notices'

const HORIZON = 60 * 24 * 3600_000

/** Keeps main's reminder timers in step with the tasks in the workspace. */
export function useReminderSync(): void {
  const tasks = useAllTasks()
  const last = useRef('')
  useEffect(() => {
    const t = setTimeout(() => {
      const items = remindersFrom(tasks, new Date(), HORIZON)
      const key = JSON.stringify(items.map((i) => [i.taskId, i.at, i.title]))
      if (key === last.current) return
      last.current = key
      void window.pb.reminders.schedule(items).catch(() => {})
    }, 500)
    return () => clearTimeout(t)
  }, [tasks])
  useEffect(
    () =>
      window.pb.reminders.onFire((item) => {
        notify('info', `Reminder: ${item.title}`, { label: 'Show', run: () => useWorkspace.getState().revealNode(item.boardId, item.nodeId) })
        useWorkspace.getState().revealNode(item.boardId, item.nodeId)
      }),
    []
  )
}
