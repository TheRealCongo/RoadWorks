import { useMemo, useState } from 'react'
import { create } from 'zustand'
import { bucketOf, sortTasks, type TaskBucket } from '@shared/taskLogic'
import type { TaskRef } from '@shared/tasks'
import { useAllTasks, patchTask } from './useTasks'
import { TaskChips } from './TaskChips'
import { TaskDetails, TaskFields } from './TaskDetails'
import { useWorkspace } from '../../store/workspace'
import { useQuickAddTask } from './QuickAddTask'
import { usePaneShown } from '../../ui/pages'
import { Glyph } from '../../ui/Glyph'
import { Plus, ArrowUpRight, MoreHorizontal, Hash, LayoutGrid, Flag } from 'lucide-react'

const BUCKETS: { id: TaskBucket; title: string }[] = [
  { id: 'overdue', title: 'Overdue' },
  { id: 'today', title: 'Today' },
  { id: 'week', title: 'Next 7 days' },
  { id: 'later', title: 'Later' },
  { id: 'nodate', title: 'No date' },
  { id: 'done', title: 'Done' }
]

const PRIORITIES: { p: number; label: string }[] = [
  { p: 0, label: 'Any priority' },
  { p: 1, label: 'Low and up' },
  { p: 2, label: 'Medium and up' },
  { p: 3, label: 'High only' }
]

const keyOf = (t: TaskRef): string => t.nodeId + t.id

/** The list the Tasks page shows: its filters (the LISTS pane), kept while you visit other pages. */
export const useTaskList = create<{ q: string; tag: string; board: string; prio: number; showDone: boolean }>(() => ({ q: '', tag: '', board: '', prio: 0, showDone: false }))

/** The list in words, for the top bar: "All open", or the filters that narrow it. */
export function useTaskListName(): string {
  const { tag, board, prio, showDone } = useTaskList()
  const title = useWorkspace((s) => (board ? s.boards[board]?.title : undefined))
  const parts = [title !== undefined ? title || 'Untitled' : '', tag ? `#${tag}` : '', prio ? PRIORITIES.find((p) => p.p === prio)?.label ?? '' : ''].filter(Boolean)
  return parts.length ? parts.join(' · ') : showDone ? 'All' : 'All open'
}

/** Tasks: LISTS (the filters), Tasks (every task, by when it's due) and TASK (the picked task's details). */
export function TasksView(): JSX.Element {
  const tasks = useAllTasks()
  const boards = useWorkspace((s) => s.boards)
  const list = useTaskList()
  const { q, tag, prio, showDone } = list
  // A board from another workspace (opened since) filters nothing.
  const board = list.board && boards[list.board] ? list.board : ''
  const setQ = (v: string): void => useTaskList.setState({ q: v })
  const setTag = (v: string): void => useTaskList.setState({ tag: v })
  const setBoard = (v: string): void => useTaskList.setState({ board: v })
  const setPrio = (v: number): void => useTaskList.setState({ prio: v })
  const setShowDone = (v: boolean): void => useTaskList.setState({ showDone: v })
  const [details, setDetails] = useState<{ t: TaskRef; rect: DOMRect } | null>(null)
  const [picked, setPicked] = useState<string | null>(null)
  const showLists = usePaneShown('tasks', 'lists')
  const showTasks = usePaneShown('tasks', 'tasks')
  const showTask = usePaneShown('tasks', 'task')
  const now = new Date()

  const real = tasks.filter((t) => t.text.trim() || t.due)
  const tags = useMemo(() => [...new Set(tasks.flatMap((t) => t.tags))].sort(), [tasks])
  const taskBoards = useMemo(() => [...new Set(tasks.map((t) => t.boardId))].map((id) => boards[id]).filter(Boolean), [tasks, boards])

  const filtered = real.filter((t) => {
    if (q && !(t.text + ' ' + t.tags.join(' ')).toLowerCase().includes(q.toLowerCase())) return false
    if (tag && !t.tags.includes(tag)) return false
    if (board && t.boardId !== board) return false
    if (prio && t.priority < prio) return false
    return true
  })
  const groups = BUCKETS.map((b) => ({
    ...b,
    items: sortTasks(filtered.filter((t) => bucketOf(t, now) === b.id)).slice(0, b.id === 'done' ? 50 : 500)
  })).filter((g) => g.items.length > 0 && (g.id !== 'done' || showDone))

  const live = details ? tasks.find((t) => t.id === details.t.id && t.nodeId === details.t.nodeId) : null
  const shown = groups.flatMap((g) => g.items)
  const sel = shown.find((t) => keyOf(t) === picked) ?? shown[0] ?? null
  const openCount = filtered.filter((t) => !t.done).length
  const openOf = (pred: (t: TaskRef) => boolean): number => real.filter((t) => !t.done && pred(t)).length

  return (
    <>
      {showLists && (
        <section className="pane side" data-pane="lists" aria-label="Lists">
          <div className="pane-head">
            <span className="title">Lists</span>
          </div>
          <div className="pane-body pad">
            <button type="button" className={`toggle ${showDone ? 'on' : ''}`} aria-pressed={showDone} onClick={() => setShowDone(!showDone)}>
              <span>Show done</span>
              <span className="state">{showDone ? 'On' : 'Off'}</span>
            </button>
            <div className="section-head">Priority</div>
            <div className="rows">
              {PRIORITIES.map(({ p, label }) => (
                <button key={p} type="button" className={`rowbtn ${prio === p ? 'lit' : ''}`} onClick={() => setPrio(p)}>
                  <Flag size={14} />
                  <span className="grow">{label}</span>
                  <span className="n">{openOf((t) => t.priority >= p)}</span>
                </button>
              ))}
            </div>
            <div className="section-head">Boards</div>
            <div className="rows">
              <button type="button" className={`rowbtn ${!board ? 'lit' : ''}`} onClick={() => setBoard('')}>
                <Glyph name="boards" />
                <span className="grow">All boards</span>
                <span className="n">{openOf(() => true)}</span>
              </button>
              {taskBoards.map((b) => (
                <button key={b.id} type="button" className={`rowbtn ${board === b.id ? 'lit' : ''}`} title={b.title} onClick={() => setBoard(board === b.id ? '' : b.id)}>
                  <LayoutGrid size={14} />
                  <span className="grow">{b.title || 'Untitled'}</span>
                  <span className="n">{openOf((t) => t.boardId === b.id)}</span>
                </button>
              ))}
            </div>
            {tags.length > 0 && (
              <>
                <div className="section-head">Tags</div>
                <div className="rows">
                  <button type="button" className={`rowbtn ${!tag ? 'lit' : ''}`} onClick={() => setTag('')}>
                    <Hash size={14} />
                    <span className="grow">All tags</span>
                  </button>
                  {tags.map((t) => (
                    <button key={t} type="button" className={`rowbtn ${tag === t ? 'lit' : ''}`} onClick={() => setTag(tag === t ? '' : t)}>
                      <Hash size={14} />
                      <span className="grow">{t}</span>
                      <span className="n">{openOf((x) => x.tags.includes(t))}</span>
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
        </section>
      )}
      {showTasks && (
        <section className="pane grow pb-tasks" data-pane="tasks" aria-label="Tasks">
          <div className="pane-head">
            <span className="title">Tasks</span>
            <span className="badge">{openCount} open</span>
            <span className="grow" />
            <label className="searchbox narrow">
              <Glyph name="search" />
              <input className="field" placeholder="Filter tasks" aria-label="Filter tasks" value={q} onChange={(e) => setQ(e.target.value)} />
            </label>
            <button type="button" className="btn sm primary" title="Add a task to your Inbox (Ctrl+Shift+A)" onClick={() => useQuickAddTask.getState().show()}>
              <Plus size={13} /> Add task <kbd>Ctrl Shift A</kbd>
            </button>
          </div>
          <div className="pane-body">
            {groups.length === 0 ? (
              <div className="empty-note">{tasks.length === 0 ? 'No tasks yet. Add a checklist to a board, or press Ctrl+Shift+A to add one to your Inbox.' : 'No tasks match these filters.'}</div>
            ) : (
              <table className="grid pb-task-grid">
                <thead>
                  <tr>
                    <th className="pb-task-check" aria-label="Done" />
                    <th>Task</th>
                    <th>From</th>
                    <th aria-label="Details" />
                  </tr>
                </thead>
                <tbody>
                  {groups.map((g) => [
                    <tr key={g.id} className={`band ${g.id}`}>
                      <td colSpan={4}>
                        {g.title}
                        <span className="n">{g.items.length}</span>
                      </td>
                    </tr>,
                    ...g.items.map((t) => (
                      <tr key={keyOf(t)} className={`pb-task-row ${t.done ? 'done' : ''} ${sel && keyOf(sel) === keyOf(t) ? 'sel' : ''}`} onClick={() => setPicked(keyOf(t))}>
                        <td className="pb-task-check">
                          <input type="checkbox" className="pb-check" aria-label="Done" checked={t.done} onClick={(e) => e.stopPropagation()} onChange={(e) => patchTask(t, { done: e.target.checked })} />
                        </td>
                        <td className="name">
                          <span className="pb-task-text">{t.text || 'Untitled task'}</span>
                          <TaskChips task={t} now={now} />
                        </td>
                        <td className="pb-task-from">
                          <button
                            className="pb-task-where"
                            title="Show on board"
                            onClick={(e) => {
                              e.stopPropagation()
                              useWorkspace.getState().revealNode(t.boardId, t.nodeId)
                            }}
                          >
                            {t.boardTitle} <span>/ {t.nodeTitle}</span>
                            <ArrowUpRight size={13} />
                          </button>
                        </td>
                        <td className="pb-task-more">
                          <button
                            className="pb-icon-btn"
                            title="Due date, priority, tags"
                            onClick={(e) => {
                              e.stopPropagation()
                              setDetails({ t, rect: (e.currentTarget as HTMLElement).getBoundingClientRect() })
                            }}
                          >
                            <MoreHorizontal size={15} />
                          </button>
                        </td>
                      </tr>
                    ))
                  ])}
                </tbody>
              </table>
            )}
          </div>
        </section>
      )}
      {showTask && (
        <section className="pane right" data-pane="task" aria-label="Task">
          <div className="pane-head">
            <span className="title">Task</span>
            {sel && <span className="badge">{sel.done ? 'Done' : BUCKETS.find((b) => b.id === bucketOf(sel, now))?.title ?? ''}</span>}
          </div>
          {sel ? (
            <div className="pane-body pad stack pb-task-pane">
              <span className="pb-headline">{sel.text || 'Untitled task'}</span>
              <dl className="kv">
                <dt>Board</dt>
                <dd>{sel.boardTitle || 'Untitled'}</dd>
                <dt>In</dt>
                <dd>{sel.nodeTitle}</dd>
              </dl>
              <div className="pb-taskpane-fields">
                <TaskFields key={keyOf(sel)} task={sel} onChange={(p) => patchTask(sel, p)} />
              </div>
              <div className="btnrow">
                <button type="button" className="btn lg primary" onClick={() => patchTask(sel, { done: !sel.done })}>
                  {sel.done ? 'Mark open' : 'Mark done'}
                </button>
                <button type="button" className="btn lg outline" onClick={() => useWorkspace.getState().revealNode(sel.boardId, sel.nodeId)}>
                  Show on board
                </button>
              </div>
            </div>
          ) : (
            <div className="pane-body empty-note">Pick a task to see its due date, reminder, priority and tags.</div>
          )}
        </section>
      )}
      {details && live && <TaskDetails task={live} anchor={details.rect} onChange={(p) => patchTask(live, p)} onClose={() => setDetails(null)} />}
    </>
  )
}
