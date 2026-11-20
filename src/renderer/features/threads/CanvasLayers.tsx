import { useEffect, useMemo, useRef, useState } from 'react'
import { useReactFlow, useViewport } from '@xyflow/react'
import type { Board, Thread } from '@shared/model'
import { addReply, addThread, deleteComment, editComment, reopenThread, resolveThread, threadPoint } from '@shared/threads'
import { useWorkspace } from '../../store/workspace'
import { absolutePos, nodeMap } from '../../store/boardOps'
import { notify } from '../../store/notices'
import { Check, Copy, MoreHorizontal, RotateCcw, X } from 'lucide-react'
import { dispatchAgentMentions, me, mentionTargets, mentionText } from './mentions'
import { initial, isUnread, markRead, relTime, useReadState, useThreadUi } from './state'
import { CommentText } from './CommentText'

const PIN = 26

/** Comment pins, in board coordinates. They keep the same screen size at any zoom. */
export function ThreadPins({ boardId }: { boardId: string }): JSX.Element | null {
  const board = useWorkspace((s) => s.boards[boardId])
  const showResolved = useThreadUi((s) => s.showResolved)
  const open = useThreadUi((s) => s.open)
  const read = useReadState((s) => s.read)
  const { zoom } = useViewport()
  if (!board || !board.threads?.length) return null
  const myId = me().id
  return (
    <div className="pb-thread-pins">
      {board.threads
        .filter((t) => showResolved || !t.resolved || (open?.threadId === t.id))
        .map((t) => {
          const p = threadPoint(t, board.nodes)
          const first = t.comments.find((c) => !c.deleted) ?? t.comments[0]
          const live = t.comments.filter((c) => !c.deleted).length
          const unread = isUnread(t, read, myId)
          return (
            <button
              key={t.id}
              className={`pb-thread-pin nodrag ${t.resolved ? 'resolved' : ''} ${open?.threadId === t.id ? 'on' : ''}`}
              data-thread={t.id}
              style={{ left: p.x, top: p.y - PIN, transform: `scale(${1 / zoom})`, ['--pin' as string]: first?.author.color ?? '#8a94a6' }}
              title={first ? `${first.author.name}: ${first.text.slice(0, 80)}` : 'Comment'}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation()
                useThreadUi.getState().openThread(boardId, t.id)
              }}
            >
              <span className="pb-thread-pin-face">{initial(first?.author.name ?? '?')}</span>
              {live > 1 && <span className="pb-thread-pin-count">{live}</span>}
              {unread && <span className="pb-thread-pin-dot" />}
            </button>
          )
        })}
    </div>
  )
}

/** While the comment tool is active: a click on a node or the canvas starts a new thread there. */
export function CommentToolLayer({ boardId }: { boardId: string }): JSX.Element | null {
  const tool = useWorkspace((s) => s.tool)
  const rf = useReactFlow()
  if (tool !== 'comment') return null
  return (
    <div
      className="pb-comment-catcher"
      onPointerDown={(e) => {
        if (e.button !== 0) return
        e.preventDefault()
        e.stopPropagation()
        const flowPt = rf.screenToFlowPosition({ x: e.clientX, y: e.clientY })
        const target = document
          .elementsFromPoint(e.clientX, e.clientY)
          .map((el) => (el as HTMLElement).closest?.('.react-flow__node') as HTMLElement | null)
          .find((el) => !!el)
        const b = useWorkspace.getState().boards[boardId]
        const nodeId = target?.getAttribute('data-id') ?? undefined
        let anchor: Thread['anchor'] = { x: Math.round(flowPt.x), y: Math.round(flowPt.y) }
        if (b && nodeId && b.nodes.some((n) => n.id === nodeId)) {
          const abs = absolutePos(b, nodeId, nodeMap(b))
          anchor = { nodeId, x: Math.round(flowPt.x - abs.x), y: Math.round(flowPt.y - abs.y) }
        }
        useThreadUi.getState().startComposer(boardId, anchor)
        useWorkspace.getState().setTool('select')
      }}
    />
  )
}

/** Turns a board point into a position inside the canvas, clamped so the popover stays visible. */
function useScreenPoint(p: { x: number; y: number } | null): { left: number; top: number } | null {
  const { x, y, zoom } = useViewport()
  if (!p) return null
  const host = document.querySelector('.pb-canvas .react-flow') as HTMLElement | null
  const w = host?.clientWidth ?? 1200
  const h = host?.clientHeight ?? 800
  const left = Math.min(Math.max(8, p.x * zoom + x + 18), w - 340)
  const top = Math.min(Math.max(8, p.y * zoom + y - 12), h - 200)
  return { left, top }
}

/** The thread popover (open thread) or the new-comment composer. */
export function ThreadPopover({ boardId }: { boardId: string }): JSX.Element | null {
  const open = useThreadUi((s) => s.open)
  const composer = useThreadUi((s) => s.composer)
  const board = useWorkspace((s) => s.boards[boardId])
  const thread = open && open.boardId === boardId ? board?.threads?.find((t) => t.id === open.threadId) ?? null : null
  const point = thread && board ? threadPoint(thread, board.nodes) : composer && composer.boardId === boardId && board ? anchorPoint(board, composer.anchor) : null
  const pos = useScreenPoint(point)

  useEffect(() => {
    if (!open && !composer) return
    const k = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') useThreadUi.getState().close()
    }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [open, composer])

  // The thread was deleted (or its board changed) while open.
  useEffect(() => {
    if (open && open.boardId === boardId && board && !thread) useThreadUi.getState().close()
  }, [open, boardId, board, thread])

  if (!pos || !board) return null
  if (composer && composer.boardId === boardId) {
    return (
      <div className="pb-thread-pop nodrag nowheel" style={pos} role="dialog" aria-label="New comment" onPointerDown={(e) => e.stopPropagation()}>
        <Composer
          boardId={boardId}
          autoFocus
          placeholder="Comment, @mention someone"
          submitLabel="Comment"
          onCancel={() => useThreadUi.getState().close()}
          onSubmit={(text) => postThread(boardId, composer.anchor, text)}
        />
      </div>
    )
  }
  if (!thread) return null
  return (
    <div className="pb-thread-pop nodrag nowheel" style={pos} role="dialog" aria-label="Comment thread" onPointerDown={(e) => e.stopPropagation()}>
      <ThreadView boardId={boardId} thread={thread} />
    </div>
  )
}

function anchorPoint(b: Board, anchor: Thread['anchor']): { x: number; y: number } {
  return threadPoint({ id: '', anchor, resolved: false, createdAt: '', comments: [] }, b.nodes)
}

function postThread(boardId: string, anchor: Thread['anchor'], text: string): void {
  const author = me()
  const known = mentionTargets(boardId)
  let created: { id: string; comment: { id: string; mentions: string[] } } | null = null
  useWorkspace.getState().change(boardId, (d) => {
    const t = addThread(d, anchor, author, text, known)
    created = { id: t.id, comment: { id: t.comments[0].id, mentions: [...t.comments[0].mentions] } }
  })
  if (!created) return
  const c = created as { id: string; comment: { id: string; mentions: string[] } }
  markRead(c.id)
  useThreadUi.getState().openThread(boardId, c.id)
  dispatchAgentMentions(boardId, c.id, c.comment)
}

function ThreadView({ boardId, thread }: { boardId: string; thread: Thread }): JSX.Element {
  const self = me()
  const [editing, setEditing] = useState<string | null>(null)
  const [menuFor, setMenuFor] = useState<string | null>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const change = useWorkspace.getState().change
  const live = thread.comments.filter((c) => !c.deleted)

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight })
    markRead(thread.id)
  }, [thread.comments.length, thread.id])

  return (
    <>
      <div className="pb-thread-head">
        <span className="pb-thread-title">{thread.resolved ? `Resolved${thread.resolvedBy ? ' by ' + thread.resolvedBy.name : ''}` : `${live.length} comment${live.length === 1 ? '' : 's'}`}</span>
        <button
          className="pb-icon-btn"
          title="Copy link"
          onClick={() => {
            void navigator.clipboard.writeText(`planboard://thread/${boardId}/${thread.id}`)
            notify('ok', 'Link to this comment copied.')
          }}
        >
          <Copy size={14} />
        </button>
        {thread.resolved ? (
          <button className="pb-icon-btn" title="Reopen" onClick={() => change(boardId, (d) => { reopenThread(d, thread.id) })}>
            <RotateCcw size={14} />
          </button>
        ) : (
          <button
            className="pb-icon-btn"
            title="Resolve"
            onClick={() => {
              change(boardId, (d) => { resolveThread(d, thread.id, self) })
              if (!useThreadUi.getState().showResolved) useThreadUi.getState().close()
            }}
          >
            <Check size={15} />
          </button>
        )}
        <button className="pb-icon-btn" title="Close (Esc)" onClick={() => useThreadUi.getState().close()}>
          <X size={14} />
        </button>
      </div>
      <div className="pb-thread-list" ref={listRef}>
        {thread.comments.map((c) =>
          c.deleted ? (
            <div key={c.id} className="pb-thread-comment deleted">Comment deleted</div>
          ) : (
            <div key={c.id} className="pb-thread-comment">
              <div className="pb-thread-meta">
                <span className="pb-thread-avatar" style={{ background: c.author.color }}>{initial(c.author.name)}</span>
                <strong>{c.author.name}</strong>
                {c.author.kind === 'agent' && <span className="pb-thread-badge">agent</span>}
                <span className="pb-thread-time" title={new Date(c.createdAt).toLocaleString()}>
                  {relTime(c.createdAt)}
                  {c.editedAt ? ' · edited' : ''}
                </span>
                {c.author.id === self.id && (
                  <span className="pb-thread-more">
                    <button className="pb-icon-btn" title="More" onClick={() => setMenuFor(menuFor === c.id ? null : c.id)}>
                      <MoreHorizontal size={14} />
                    </button>
                    {menuFor === c.id && (
                      <span className="pb-thread-menu">
                        <button onClick={() => { setEditing(c.id); setMenuFor(null) }}>Edit</button>
                        <button
                          className="danger"
                          onClick={() => {
                            setMenuFor(null)
                            change(boardId, (d) => { deleteComment(d, thread.id, c.id, self.id) })
                          }}
                        >
                          Delete
                        </button>
                      </span>
                    )}
                  </span>
                )}
              </div>
              {editing === c.id ? (
                <Composer
                  boardId={boardId}
                  initialText={c.text}
                  autoFocus
                  submitLabel="Save"
                  onCancel={() => setEditing(null)}
                  onSubmit={(text) => {
                    change(boardId, (d) => { editComment(d, thread.id, c.id, self.id, text, mentionTargets(boardId)) })
                    setEditing(null)
                  }}
                />
              ) : (
                <CommentText text={c.text} />
              )}
            </div>
          )
        )}
      </div>
      {!thread.resolved && (
        <Composer
          boardId={boardId}
          placeholder="Reply"
          submitLabel="Reply"
          onSubmit={(text) => {
            let added: { id: string; mentions: string[] } | null = null
            change(boardId, (d) => {
              const c = addReply(d, thread.id, self, text, mentionTargets(boardId))
              if (c) added = { id: c.id, mentions: [...c.mentions] }
            })
            if (added) dispatchAgentMentions(boardId, thread.id, added)
          }}
        />
      )}
    </>
  )
}

/** A comment box with @mention autocomplete. Ctrl+Enter sends. */
export function Composer({
  boardId,
  initialText = '',
  placeholder,
  submitLabel,
  autoFocus,
  onSubmit,
  onCancel
}: {
  boardId: string
  initialText?: string
  placeholder?: string
  submitLabel: string
  autoFocus?: boolean
  onSubmit(text: string): void
  onCancel?(): void
}): JSX.Element {
  const [text, setText] = useState(initialText)
  const [caret, setCaret] = useState(initialText.length)
  const [pick, setPick] = useState(0)
  const ref = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    if (autoFocus) setTimeout(() => ref.current?.focus(), 0)
  }, [autoFocus])

  const query = useMemo(() => {
    const before = text.slice(0, caret)
    const m = /@"([^"]*)$/.exec(before) ?? /@([A-Za-z0-9_-]*)$/.exec(before)
    return m ? { q: m[1].toLowerCase(), start: m.index } : null
  }, [text, caret])
  const options = useMemo(() => {
    if (!query) return []
    return mentionTargets(boardId)
      .filter((t) => t.name.toLowerCase().includes(query.q))
      .sort((a, b) => Number(!a.name.toLowerCase().startsWith(query.q)) - Number(!b.name.toLowerCase().startsWith(query.q)))
      .slice(0, 6)
  }, [query, boardId])

  const insert = (name: string): void => {
    if (!query) return
    const next = text.slice(0, query.start) + mentionText(name) + ' ' + text.slice(caret)
    const at = query.start + mentionText(name).length + 1
    setText(next)
    setCaret(at)
    setTimeout(() => {
      ref.current?.focus()
      ref.current?.setSelectionRange(at, at)
    }, 0)
  }
  const send = (): void => {
    const t = text.trim()
    if (!t) return
    onSubmit(t)
    setText('')
    setCaret(0)
  }

  return (
    <div className="pb-thread-composer">
      <textarea
        ref={ref}
        value={text}
        placeholder={placeholder}
        rows={2}
        onChange={(e) => {
          setText(e.target.value)
          setCaret(e.target.selectionStart ?? e.target.value.length)
          setPick(0)
        }}
        onSelect={(e) => setCaret(e.currentTarget.selectionStart ?? 0)}
        onKeyDown={(e) => {
          e.stopPropagation()
          if (options.length && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
            e.preventDefault()
            setPick((p) => (p + (e.key === 'ArrowDown' ? 1 : options.length - 1)) % options.length)
          } else if (options.length && (e.key === 'Tab' || (e.key === 'Enter' && !e.ctrlKey && !e.metaKey))) {
            e.preventDefault()
            insert(options[pick].name)
          } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
            e.preventDefault()
            send()
          } else if (e.key === 'Escape') {
            e.preventDefault()
            onCancel?.()
          }
        }}
      />
      {options.length > 0 && (
        <div className="pb-thread-mentions" role="listbox">
          {options.map((o, i) => (
            <button key={o.id} role="option" aria-selected={i === pick} className={i === pick ? 'on' : ''} onMouseDown={(e) => { e.preventDefault(); insert(o.name) }}>
              {o.name}
              {o.kind === 'agent' && <span className="pb-thread-badge">agent</span>}
            </button>
          ))}
        </div>
      )}
      <div className="pb-thread-actions">
        <small>Ctrl+Enter</small>
        {onCancel && (
          <button className="pb-btn small ghost" onClick={onCancel}>
            Cancel
          </button>
        )}
        <button className="pb-btn small primary" disabled={!text.trim()} onClick={send}>
          {submitLabel}
        </button>
      </div>
    </div>
  )
}
