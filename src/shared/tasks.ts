/** A task item: one row of a todo node or one kanban card. */
export interface TaskItem {
  id: string
  text: string
  done: boolean
  doneAt?: string
  /** 'YYYY-MM-DD' (all day) or a full ISO datetime. */
  due?: string
  priority: 0 | 1 | 2 | 3
  tags: string[]
  /** ISO datetime of the reminder. */
  remind?: string
}

/** A task located in the workspace. */
export interface TaskRef extends TaskItem {
  boardId: string
  nodeId: string
  boardTitle: string
  nodeTitle: string
}

export function newTaskItem(id: string, text = ''): TaskItem {
  return { id, text, done: false, priority: 0, tags: [] }
}

export function normalizeTask(raw: Partial<TaskItem> & { id: string }): TaskItem {
  return {
    id: raw.id,
    text: typeof raw.text === 'string' ? raw.text : '',
    done: !!raw.done,
    doneAt: raw.doneAt,
    due: raw.due,
    priority: ([0, 1, 2, 3] as const).includes(raw.priority as 0) ? (raw.priority as TaskItem['priority']) : 0,
    tags: Array.isArray(raw.tags) ? raw.tags.filter((t) => typeof t === 'string') : [],
    remind: raw.remind
  }
}
