import { Fragment, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Columns3, Plus, MoreHorizontal, Check, Square, ArrowLeft, ArrowRight, Trash2, GripVertical } from 'lucide-react'
import { newId } from '@shared/ids'
import { newTaskItem, normalizeTask, type TaskItem } from '@shared/tasks'
import { parseQuickAdd } from '@shared/taskLogic'
import { registerNode } from '../registry'
import { LiveInput } from '../../ui/LiveInput'
import type { NodeViewProps } from '../types'
import { TaskDetails } from '../../features/tasks/TaskDetails'
import { TaskChips } from '../../features/tasks/TaskChips'
import { allCards, moveCard, setCardTask, type KanbanColumn, type KanbanData } from './logic'
import './style.css'

const CARD_MIME = 'application/x-planboard-card'

interface ColumnMenuProps {
  col: KanbanColumn
  anchor: DOMRect
  canLeft: boolean
  canRight: boolean
  onToggleDone(): void
  onMove(dir: -1 | 1): void
  onDelete(): void
  onClose(): void
}

function ColumnMenu({ col, anchor, canLeft, canRight, onToggleDone, onMove, onDelete, onClose }: ColumnMenuProps): JSX.Element {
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
  const left = Math.min(anchor.left, window.innerWidth - 210)
  const top = anchor.bottom + 6 + 180 > window.innerHeight ? Math.max(8, anchor.top - 186) : anchor.bottom + 6
  const empty = col.cards.length === 0
  return createPortal(
    <div className="pb-kanban-menu" ref={ref} style={{ left, top }} role="menu" onKeyDown={(e) => e.stopPropagation()}>
      <button role="menuitem" className={col.doneColumn ? 'on' : ''} onClick={() => { onToggleDone(); onClose() }}>
        {col.doneColumn ? <Check size={14} /> : <Square size={14} />}
        <span>Mark as done column</span>
      </button>
      <button role="menuitem" disabled={!canLeft} onClick={() => { onMove(-1); onClose() }}>
        <ArrowLeft size={14} />
        <span>Move left</span>
      </button>
      <button role="menuitem" disabled={!canRight} onClick={() => { onMove(1); onClose() }}>
        <ArrowRight size={14} />
        <span>Move right</span>
      </button>
      <button
        role="menuitem"
        className="danger"
        disabled={!empty}
        title={empty ? undefined : 'Move or delete its cards first'}
        onClick={() => { onDelete(); onClose() }}
      >
        <Trash2 size={14} />
        <span>Delete column</span>
      </button>
    </div>,
    document.body
  )
}

function dropIndex(e: { clientY: number; target: EventTarget }, col: KanbanColumn): number {
  const el = (e.target as HTMLElement).closest('.pb-kanban-card') as HTMLElement | null
  if (!el) return col.cards.length
  const id = el.getAttribute('data-card-id')
  const idx = col.cards.findIndex((c) => c.id === id)
  if (idx < 0) return col.cards.length
  const rect = el.getBoundingClientRect()
  return e.clientY < rect.top + rect.height / 2 ? idx : idx + 1
}

function KanbanView({ node, update }: NodeViewProps<KanbanData>): JSX.Element {
  const d = node.data
  const [details, setDetails] = useState<{ id: string; rect: DOMRect } | null>(null)
  const [menu, setMenu] = useState<{ col: KanbanColumn; rect: DOMRect } | null>(null)
  const [drop, setDrop] = useState<{ columnId: string; index: number } | null>(null)
  const drag = useRef<{ cardId: string; columnId: string } | null>(null)

  const openCount = d.columns.reduce((n, c) => n + (c.doneColumn ? 0 : c.cards.length), 0)

  const patchCard = (id: string, p: Partial<TaskItem>, key?: string): void =>
    update((x) => setCardTask(x, id, p), key)

  const addFromDraft = (col: KanbanColumn, text: string): void => {
    const t = text.trim()
    if (!t) return
    const q = parseQuickAdd(t, new Date())
    const card: TaskItem = { ...newTaskItem(newId(), q.text || t), priority: q.priority, tags: q.tags }
    if (q.due) card.due = q.due
    if (q.remind) card.remind = q.remind
    update((x) => {
      const c = x.columns.find((k) => k.id === col.id)
      if (c) {
        c.cards.push(card)
        if (c.doneColumn) {
          card.done = true
          card.doneAt = new Date().toISOString()
        }
      }
    })
  }

  const onDragStart = (e: React.DragEvent, col: KanbanColumn, card: TaskItem): void => {
    drag.current = { cardId: card.id, columnId: col.id }
    e.dataTransfer.setData(CARD_MIME, card.id)
    e.dataTransfer.effectAllowed = 'move'
  }

  const onDragEnd = (): void => {
    drag.current = null
    setDrop(null)
  }

  const onColDragOver = (e: React.DragEvent, col: KanbanColumn): void => {
    if (!drag.current) return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'
    setDrop({ columnId: col.id, index: dropIndex(e, col) })
  }

  const onColDrop = (e: React.DragEvent, col: KanbanColumn): void => {
    const src = drag.current
    drag.current = null
    setDrop(null)
    if (!src) return
    e.preventDefault()
    e.stopPropagation()
    const raw = dropIndex(e, col)
    let index = raw
    if (src.columnId === col.id) {
      const fromIdx = col.cards.findIndex((k) => k.id === src.cardId)
      if (fromIdx >= 0 && fromIdx < raw) index = raw - 1
    }
    update((x) => moveCard(x, src.cardId, col.id, index))
  }

  const detailCard = details ? d.columns.flatMap((c) => c.cards).find((k) => k.id === details.id) : null

  return (
    <div className="pb-kanban">
      <div className="pb-kanban-head">
        <LiveInput
          className="pb-kanban-title nodrag"
          value={d.title}
          placeholder="Board"
          onValue={(v) => update((x) => { x.title = v }, 'title:' + node.id)}
          onKeyDown={(e) => e.stopPropagation()}
        />
        <span className="pb-kanban-count">{openCount} open</span>
      </div>
      <div className="pb-kanban-scroll nowheel">
        {d.columns.map((col, ci) => (
          <div key={col.id} className={`pb-kanban-col ${col.doneColumn ? 'done' : ''}`}>
            <div className="pb-kanban-col-head">
              <LiveInput
                className="pb-kanban-col-title nodrag"
                value={col.title}
                placeholder="Column"
                onValue={(v) => update((x) => {
                  const c = x.columns.find((k) => k.id === col.id)
                  if (c) c.title = v
                }, 'coltitle:' + col.id)}
                onKeyDown={(e) => e.stopPropagation()}
              />
              <span className="pb-kanban-col-count">{col.cards.length}</span>
              <button
                className="pb-icon-btn pb-kanban-col-menu nodrag"
                title="Column options"
                onClick={(e) => setMenu({ col, rect: (e.currentTarget as HTMLElement).getBoundingClientRect() })}
              >
                <MoreHorizontal size={14} />
              </button>
            </div>
            <div className="pb-kanban-cards" onDragOver={(e) => onColDragOver(e, col)} onDrop={(e) => onColDrop(e, col)}>
              {col.cards.map((card, i) => (
                <Fragment key={card.id}>
                  {drop && drop.columnId === col.id && drop.index === i && <div className="pb-kanban-drop" />}
                  <div
                    className={`pb-kanban-card ${col.doneColumn ? 'done' : ''}`}
                    data-card-id={card.id}
                  >
                    <span
                      className="pb-kanban-grip nodrag"
                      draggable
                      title="Drag card"
                      onDragStart={(e) => onDragStart(e, col, card)}
                      onDragEnd={onDragEnd}
                    >
                      <GripVertical size={12} />
                    </span>
                    <div className="pb-kanban-card-main">
                      <LiveInput
                        className="pb-kanban-card-text nodrag"
                        value={card.text}
                        placeholder="Card"
                        onValue={(v) => patchCard(card.id, { text: v }, 'cardtext:' + card.id)}
                        onKeyDown={(e) => e.stopPropagation()}
                      />
                      <TaskChips task={card} />
                    </div>
                    <button
                      className="pb-icon-btn pb-kanban-more nodrag"
                      title="Due date, priority, tags"
                      onClick={(e) => setDetails({ id: card.id, rect: (e.currentTarget as HTMLElement).getBoundingClientRect() })}
                    >
                      <MoreHorizontal size={14} />
                    </button>
                  </div>
                </Fragment>
              ))}
              {drop && drop.columnId === col.id && drop.index >= col.cards.length && <div className="pb-kanban-drop" />}
            </div>
            <AddCard col={col} onAdd={addFromDraft} />
          </div>
        ))}
        <button className="pb-kanban-add-col nodrag" onClick={() => update((x) => { x.columns.push({ id: newId(), title: '', doneColumn: false, cards: [] }) })}>
          <Plus size={14} />
          <span>Add column</span>
        </button>
      </div>
      {details && detailCard && (
        <TaskDetails
          task={detailCard}
          anchor={details.rect}
          onChange={(p) => patchCard(detailCard.id, p)}
          onClose={() => setDetails(null)}
          onDelete={() => update((x) => {
            for (const c of x.columns) c.cards = c.cards.filter((k) => k.id !== detailCard.id)
          })}
        />
      )}
      {menu && (
        <ColumnMenu
          col={menu.col}
          anchor={menu.rect}
          canLeft={d.columns.findIndex((c) => c.id === menu.col.id) > 0}
          canRight={d.columns.findIndex((c) => c.id === menu.col.id) < d.columns.length - 1}
          onToggleDone={() => {
            const makeDone = !menu.col.doneColumn
            update((x) => {
              const c = x.columns.find((k) => k.id === menu.col.id)
              if (!c) return
              c.doneColumn = makeDone
              for (const card of c.cards) {
                if (makeDone) {
                  card.done = true
                  card.doneAt = new Date().toISOString()
                } else {
                  card.done = false
                  delete card.doneAt
                }
              }
            })
          }}
          onMove={(dir) => update((x) => {
            const i = x.columns.findIndex((k) => k.id === menu.col.id)
            const j = i + dir
            if (i < 0 || j < 0 || j >= x.columns.length) return
            const [c] = x.columns.splice(i, 1)
            x.columns.splice(j, 0, c)
          })}
          onDelete={() => update((x) => { x.columns = x.columns.filter((k) => k.id !== menu.col.id) })}
          onClose={() => setMenu(null)}
        />
      )}
    </div>
  )
}

function AddCard({ col, onAdd }: { col: KanbanColumn; onAdd(col: KanbanColumn, text: string): void }): JSX.Element {
  const [draft, setDraft] = useState('')
  return (
    <div className="pb-kanban-add nodrag">
      <Plus size={14} />
      <input
        value={draft}
        placeholder="Add a card, e.g. Fix spawn #release fri 5pm !high"
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          e.stopPropagation()
          if (e.key === 'Enter') {
            onAdd(col, draft)
            setDraft('')
          }
        }}
      />
    </div>
  )
}

registerNode<KanbanData>({
  type: 'kanban',
  label: 'Kanban',
  icon: Columns3,
  category: 'tasks',
  description: 'Columns of task cards you drag between stages.',
  defaultSize: { w: 760, h: 440 },
  minSize: { w: 360, h: 220 },
  dataVersion: 1,
  editable: false,
  createData: () => ({
    title: '',
    columns: [
      { id: newId(), title: 'To do', doneColumn: false, cards: [] },
      { id: newId(), title: 'Doing', doneColumn: false, cards: [] },
      { id: newId(), title: 'Done', doneColumn: true, cards: [] }
    ]
  }),
  Component: KanbanView,
  toText: (d) => [
    d.title || 'Kanban',
    ...d.columns.flatMap((c) => [c.title, ...c.cards.map((t) => t.text)])
  ].join('\n'),
  tasks: (d) => allCards(d),
  setTask: (d, id, p) => setCardTask(d, id, p),
  migrate: (d) => ({
    title: typeof d?.title === 'string' ? d.title : '',
    columns: Array.isArray(d?.columns)
      ? d.columns.map((c: any) => ({
          id: typeof c?.id === 'string' ? c.id : newId(),
          title: typeof c?.title === 'string' ? c.title : '',
          doneColumn: !!c?.doneColumn,
          color: typeof c?.color === 'string' ? c.color : undefined,
          cards: Array.isArray(c?.cards) ? c.cards.map(normalizeTask) : []
        }))
      : []
  })
})
