import { useMemo } from 'react'
import type { Board } from '@shared/model'
import type { TaskRef } from '@shared/tasks'
import { bucketOf } from '@shared/taskLogic'
import { getNodeDef } from '../../nodes/registry'
import { useWorkspace } from '../../store/workspace'
import { docToPlain } from '../../nodes/text/docText'

/** Every task item in the workspace, with its location. */
export function collectTasks(boards: Record<string, Board>, archived: string[] = []): TaskRef[] {
  const out: TaskRef[] = []
  const skip = new Set(archived)
  for (const b of Object.values(boards)) {
    if (skip.has(b.id)) continue
    for (const n of b.nodes) {
      const def = getNodeDef(n.type)
      if (!def?.tasks) continue
      let items
      try {
        items = def.tasks(n.data)
      } catch {
        continue
      }
      const nodeTitle = (n.data as { title?: string }).title || def.label
      for (const t of items) out.push({ ...t, boardId: b.id, nodeId: n.id, boardTitle: b.title, nodeTitle })
    }
  }
  return out
}

export function useAllTasks(): TaskRef[] {
  const boards = useWorkspace((s) => s.boards)
  const archived = useWorkspace((s) => s.meta?.archived)
  return useMemo(() => collectTasks(boards, archived), [boards, archived])
}

export function useTaskCounts(): { overdue: number; today: number } {
  const tasks = useAllTasks()
  return useMemo(() => {
    const now = new Date()
    let overdue = 0
    let today = 0
    for (const t of tasks) {
      const b = bucketOf(t, now)
      if (b === 'overdue') overdue++
      else if (b === 'today') today++
    }
    return { overdue, today }
  }, [tasks])
}

/** Applies a patch to one task wherever it lives. */
export function patchTask(t: { boardId: string; nodeId: string; id: string }, patch: Parameters<NonNullable<ReturnType<typeof getNodeDef>>['setTask'] & {}>[2]): void {
  const s = useWorkspace.getState()
  s.change(t.boardId, (b) => {
    const n = b.nodes.find((x) => x.id === t.nodeId)
    const def = n ? getNodeDef(n.type) : undefined
    if (n && def?.setTask) def.setTask(n.data, t.id, patch)
  })
}

void docToPlain
