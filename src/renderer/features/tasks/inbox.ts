import { newId } from '@shared/ids'
import { newTaskItem, type TaskItem } from '@shared/tasks'
import { useWorkspace } from '../../store/workspace'
import { makeNode } from '../../canvas/actions'

/** Adds a task to the workspace inbox checklist, creating the Inbox board on first use. */
export function addToInbox(fields: Omit<TaskItem, 'id' | 'done'>): { boardId: string; nodeId: string } {
  const s = useWorkspace.getState()
  const meta = s.meta!
  let boardId = meta.inboxBoardId && s.boards[meta.inboxBoardId] ? meta.inboxBoardId : null
  if (boardId && meta.archived.includes(boardId)) s.restoreBoard(boardId)
  if (!boardId) {
    const b = s.createBoard(meta.rootBoardId, 'Inbox')
    boardId = b.id
    s.setMeta((m) => { m.inboxBoardId = b.id })
  }
  const board = useWorkspace.getState().boards[boardId]
  let todo = board.nodes.find((n) => n.type === 'todo')
  if (!todo) {
    todo = makeNode('todo', 0, 0, { title: 'Inbox', items: [], hideDone: false }, { w: 420, h: 520 })
    const rec = todo
    s.change(boardId, (b) => { b.nodes.push(rec) })
  }
  const nodeId = todo.id
  const item: TaskItem = { ...newTaskItem(newId(), fields.text), ...fields, done: false }
  s.change(boardId, (b) => {
    const n = b.nodes.find((x) => x.id === nodeId)
    if (n) (n.data as { items: TaskItem[] }).items.push(item)
  })
  return { boardId, nodeId }
}
