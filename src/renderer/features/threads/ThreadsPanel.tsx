import { useMemo, useState } from 'react'
import type { Thread } from '@shared/model'
import { threadPoint } from '@shared/threads'
import { useWorkspace } from '../../store/workspace'
import { flow } from '../../canvas/flowApi'
import { me } from './mentions'
import { initial, isUnread, relTime, useReadState, useThreadUi } from './state'

type Filter = 'open' | 'resolved' | 'mentions' | 'mine'

interface Row {
  boardId: string
  boardTitle: string
  thread: Thread
}

/** Jumps to a thread: opens its board, centres its pin and opens the popover. */
export function goToThread(boardId: string, threadId: string): void {
  const s = useWorkspace.getState()
  if (s.currentBoardId !== boardId || s.view !== 'board') s.navigate(boardId)
  const t = useWorkspace.getState().boards[boardId]?.threads.find((x) => x.id === threadId)
  if (t?.resolved) useThreadUi.getState().setShowResolved(true)
  useThreadUi.getState().openThread(boardId, threadId)
  // The canvas may be mounting after navigate: centre on the next frames.
  const centre = (tries: number): void => {
    const b = useWorkspace.getState().boards[boardId]
    const th = b?.threads.find((x) => x.id === threadId)
    const f = flow()
    if (b && th && f && useWorkspace.getState().currentBoardId === boardId) {
      const p = threadPoint(th, b.nodes)
      void f.setCenter(p.x + 140, p.y + 40, { zoom: Math.max(f.getZoom(), 0.8), duration: 350 })
    } else if (tries > 0) setTimeout(() => centre(tries - 1), 60)
  }
  centre(10)
}

export function ThreadsPanel(): JSX.Element {
  const boards = useWorkspace((s) => s.boards)
  const currentBoardId = useWorkspace((s) => s.currentBoardId)
  const read = useReadState((s) => s.read)
  const showResolved = useThreadUi((s) => s.showResolved)
  const [filter, setFilter] = useState<Filter>('open')
  const [scope, setScope] = useState<'board' | 'all'>('board')
  const myId = me().id

  const all = useMemo<Row[]>(() => {
    const list = scope === 'board' && currentBoardId && boards[currentBoardId] ? [boards[currentBoardId]] : Object.values(boards)
    return list.flatMap((b) => (b.threads ?? []).map((thread) => ({ boardId: b.id, boardTitle: b.title, thread })))
  }, [boards, currentBoardId, scope])

  const counts: Record<Filter, number> = {
    open: all.filter((r) => !r.thread.resolved).length,
    resolved: all.filter((r) => r.thread.resolved).length,
    mentions: all.filter((r) => r.thread.comments.some((c) => !c.deleted && c.mentions.includes(myId))).length,
    mine: all.filter((r) => r.thread.comments[0]?.author.id === myId).length
  }
  const rows = all
    .filter((r) =>
      filter === 'open' ? !r.thread.resolved
        : filter === 'resolved' ? r.thread.resolved
          : filter === 'mentions' ? r.thread.comments.some((c) => !c.deleted && c.mentions.includes(myId))
            : r.thread.comments[0]?.author.id === myId
    )
    .sort((a, b) => lastAt(b.thread).localeCompare(lastAt(a.thread)))

  return (
    <div className="pb-threads-panel">
      <div className="pb-threads-filters" role="tablist" aria-label="Filter comments">
        {(['open', 'resolved', 'mentions', 'mine'] as Filter[]).map((f) => (
          <button key={f} role="tab" aria-selected={filter === f} className={filter === f ? 'on' : ''} data-filter={f} onClick={() => setFilter(f)}>
            {f === 'open' ? 'Open' : f === 'resolved' ? 'Resolved' : f === 'mentions' ? 'Mentions me' : 'Mine'}
            <span className="count">{counts[f]}</span>
          </button>
        ))}
      </div>
      <div className="pb-threads-scope">
        <label>
          <input type="radio" checked={scope === 'board'} onChange={() => setScope('board')} /> This board
        </label>
        <label>
          <input type="radio" checked={scope === 'all'} onChange={() => setScope('all')} /> Every board
        </label>
        <label className="right">
          <input type="checkbox" checked={showResolved} onChange={(e) => useThreadUi.getState().setShowResolved(e.target.checked)} /> Show resolved pins
        </label>
      </div>
      {rows.length === 0 ? (
        <p className="pb-threads-empty">
          {filter === 'open' ? 'No open comments. Press C and click a card or the canvas to start one.' : 'Nothing here.'}
        </p>
      ) : (
        <ul className="pb-threads-list">
          {rows.map(({ boardId, boardTitle, thread }) => {
            const first = thread.comments.find((c) => !c.deleted) ?? thread.comments[0]
            const replies = thread.comments.filter((c) => !c.deleted).length - 1
            const unread = isUnread(thread, read, myId)
            return (
              <li key={thread.id}>
                <button className={`pb-threads-row ${unread ? 'unread' : ''}`} onClick={() => goToThread(boardId, thread.id)}>
                  <span className="pb-thread-avatar" style={{ background: first?.author.color }}>{initial(first?.author.name ?? '?')}</span>
                  <span className="body">
                    <span className="who">
                      <strong>{first?.author.name}</strong> <span className="when">{relTime(lastAt(thread))}</span>
                      {thread.resolved && <span className="pb-thread-badge">resolved</span>}
                    </span>
                    <span className="text">{first?.text || 'Comment deleted'}</span>
                    <span className="meta">
                      {replies > 0 ? `${replies} repl${replies === 1 ? 'y' : 'ies'}` : 'No replies'}
                      {scope === 'all' ? ` · ${boardTitle}` : ''}
                    </span>
                  </span>
                  {unread && <span className="pb-threads-unread" aria-label="Unread" />}
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

function lastAt(t: Thread): string {
  return t.comments.reduce((m, c) => (c.createdAt > m ? c.createdAt : m), t.createdAt)
}
