import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { format } from 'date-fns'
import { CalendarDays, ChevronLeft, ChevronRight, Eye, EyeOff, Trash2 } from 'lucide-react'
import { newId } from '@shared/ids'
import type { TaskRef } from '@shared/tasks'
import { registerNode } from '../registry'
import { LiveInput } from '../../ui/LiveInput'
import { useWorkspace } from '../../store/workspace'
import { useAllTasks } from '../../features/tasks/useTasks'
import type { NodeViewProps } from '../types'
import {
  addDays,
  eventsOnDay,
  fromYmd,
  monthGrid,
  moveEvent,
  shiftCursor,
  tasksOnDay,
  toYmd,
  weekDays,
  type CalendarView,
  type CalEvent
} from './calendarMath'
import './style.css'

interface CalendarScope {
  kind: 'workspace' | 'board' | 'tag'
  value?: string
}

interface CalendarData {
  title: string
  view: CalendarView
  cursor: string
  scope: CalendarScope
  showTasks: boolean
  events: CalEvent[]
}

const DOW = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su']
const HOURS = Array.from({ length: 17 }, (_, i) => 6 + i) // 06:00..22:00 labels
const HOUR_PX = 44
const HOUR_MS = 60 * 60 * 1000
const SWATCHES = ['#f2c14e', '#e06c75', '#61afef', '#98c379', '#c678dd', '#56b6c2', '#d19a66']

interface EventEditorProps {
  ev: CalEvent
  anchor: DOMRect
  onChange(p: Partial<CalEvent>): void
  onDelete(): void
  onClose(): void
}

function EventEditor({ ev, anchor, onChange, onDelete, onClose }: EventEditorProps): JSX.Element {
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

  const startDate = ev.allDay ? ev.start : format(new Date(ev.start), 'yyyy-MM-dd')
  const startTime = ev.allDay ? '' : format(new Date(ev.start), 'HH:mm')
  const endDate = ev.allDay ? ev.end || ev.start : format(new Date(ev.end || ev.start), 'yyyy-MM-dd')
  const endTime = ev.allDay ? '' : format(new Date(ev.end || ev.start), 'HH:mm')

  const setAllDay = (on: boolean): void => {
    if (on) {
      onChange({ allDay: true, start: startDate, end: endDate || startDate })
    } else {
      const sd = startDate || toYmd(new Date())
      const ed = endDate || sd
      const [sh, sm] = (startTime || '09:00').split(':').map(Number)
      const [eh, em] = (endTime || '10:00').split(':').map(Number)
      const [sy, smo, sday] = sd.split('-').map(Number)
      const [ey, emo, eday] = ed.split('-').map(Number)
      onChange({
        allDay: false,
        start: new Date(sy, smo - 1, sday, sh, sm).toISOString(),
        end: new Date(ey, emo - 1, eday, eh, em).toISOString()
      })
    }
  }

  const setStart = (date: string, time: string): void => {
    if (!date) return
    if (ev.allDay) onChange({ start: date, end: date })
    else {
      const [h, m] = (time || '00:00').split(':').map(Number)
      const [y, mo, d] = date.split('-').map(Number)
      onChange({ start: new Date(y, mo - 1, d, h, m).toISOString() })
    }
  }

  const setEnd = (date: string, time: string): void => {
    if (!date) return
    if (ev.allDay) onChange({ end: date })
    else {
      const [h, m] = (time || '00:00').split(':').map(Number)
      const [y, mo, d] = date.split('-').map(Number)
      onChange({ end: new Date(y, mo - 1, d, h, m).toISOString() })
    }
  }

  const left = Math.min(anchor.left, window.innerWidth - 300)
  const top = anchor.bottom + 8 + 340 > window.innerHeight ? Math.max(8, anchor.top - 340) : anchor.bottom + 8

  return createPortal(
    <div className="pb-calendar-pop" ref={ref} style={{ left, top }} onKeyDown={(e) => e.stopPropagation()}>
      <LiveInput className="pb-calendar-pop-title" value={ev.title} placeholder="Event" onValue={(v) => onChange({ title: v })} />
      <label className="pb-calendar-check">
        <input type="checkbox" checked={ev.allDay} onChange={(e) => setAllDay(e.target.checked)} />
        All day
      </label>
      <div className="pb-calendar-pop-row">
        <input type="date" value={startDate} onChange={(e) => setStart(e.target.value, startTime)} />
        {!ev.allDay && <input type="time" value={startTime} onChange={(e) => setStart(startDate, e.target.value)} />}
      </div>
      <div className="pb-calendar-pop-row">
        <input type="date" value={endDate} onChange={(e) => setEnd(e.target.value, endTime)} />
        {!ev.allDay && <input type="time" value={endTime} onChange={(e) => setEnd(endDate, e.target.value)} />}
      </div>
      <div className="pb-calendar-swatches">
        {SWATCHES.map((c) => (
          <button
            key={c}
            className={`pb-calendar-swatch ${ev.color === c ? 'on' : ''}`}
            style={{ background: c }}
            title="Color"
            onClick={() => onChange({ color: ev.color === c ? undefined : c })}
          />
        ))}
        <button className={`pb-calendar-swatch none ${!ev.color ? 'on' : ''}`} title="No color" onClick={() => onChange({ color: undefined })} />
      </div>
      <LiveInput className="pb-calendar-pop-notes" value={ev.notes ?? ''} placeholder="Notes" onValue={(v) => onChange({ notes: v || undefined })} />
      <div className="pb-calendar-pop-actions">
        <button className="pb-btn danger small" onClick={onDelete}>
          <Trash2 size={13} /> Delete
        </button>
      </div>
    </div>,
    document.body
  )
}

function CalendarView({ node, boardId, update }: NodeViewProps<CalendarData>): JSX.Element {
  const d = node.data
  const allTasks = useAllTasks()
  const [editor, setEditor] = useState<{ id: string; rect: DOMRect } | null>(null)
  const dragId = useRef<string | null>(null)

  const tags = useMemo(() => [...new Set(allTasks.flatMap((t) => t.tags))].sort(), [allTasks])
  const scopedTasks = useMemo(() => {
    if (d.scope.kind === 'board') return allTasks.filter((t) => t.boardId === boardId)
    if (d.scope.kind === 'tag') return allTasks.filter((t) => t.tags.includes(d.scope.value ?? ''))
    return allTasks
  }, [allTasks, d.scope, boardId])

  const today = toYmd(new Date())
  const scopeKey = d.scope.kind === 'tag' ? `tag:${d.scope.value}` : d.scope.kind

  const setView = (v: CalendarView): void => update((x) => { x.view = v })
  const shift = (dir: number): void => update((x) => { x.cursor = shiftCursor(x.cursor, x.view, dir) })
  const goToday = (): void => update((x) => { x.cursor = toYmd(new Date()) })
  const setScope = (key: string): void =>
    update((x) => {
      if (key === 'workspace') x.scope = { kind: 'workspace' }
      else if (key === 'board') x.scope = { kind: 'board' }
      else x.scope = { kind: 'tag', value: key.slice(4) }
    })

  const patchEvent = (id: string, p: Partial<CalEvent>, key?: string): void =>
    update((x) => {
      const ev = x.events.find((e) => e.id === id)
      if (!ev) return
      Object.assign(ev, p)
      for (const k of Object.keys(p) as (keyof CalEvent)[]) if (p[k] === undefined) delete ev[k]
    }, key)

  const addAllDay = (day: string, rect: DOMRect): void => {
    const ev: CalEvent = { id: newId(), title: '', start: day, end: day, allDay: true }
    update((x) => { x.events.push(ev) })
    setEditor({ id: ev.id, rect })
  }

  const addTimed = (day: string, hour: number, rect: DOMRect): void => {
    const base = fromYmd(day) ?? new Date()
    const start = new Date(base.getFullYear(), base.getMonth(), base.getDate(), hour, 0, 0)
    const end = new Date(start.getTime() + HOUR_MS)
    const ev: CalEvent = { id: newId(), title: '', start: start.toISOString(), end: end.toISOString(), allDay: false }
    update((x) => { x.events.push(ev) })
    setEditor({ id: ev.id, rect })
  }

  const moveEventTo = (id: string, day: string): void =>
    update((x) => {
      const idx = x.events.findIndex((e) => e.id === id)
      if (idx >= 0) x.events[idx] = moveEvent(x.events[idx], day)
    })

  const deleteEvent = (id: string): void => {
    update((x) => { x.events = x.events.filter((e) => e.id !== id) })
    setEditor(null)
  }

  const eventChip = (ev: CalEvent, timed?: boolean): JSX.Element => (
    <div
      key={ev.id}
      className="pb-calendar-chip event nodrag"
      draggable
      title={ev.notes || ev.title}
      style={ev.color ? { background: `color-mix(in srgb, ${ev.color} 30%, transparent)`, borderLeftColor: ev.color } : undefined}
      onDragStart={(e) => {
        dragId.current = ev.id
        e.dataTransfer.setData('application/x-planboard-event', ev.id)
        e.dataTransfer.effectAllowed = 'move'
      }}
      onDoubleClick={(e) => {
        e.stopPropagation()
        setEditor({ id: ev.id, rect: (e.currentTarget as HTMLElement).getBoundingClientRect() })
      }}
    >
      <span className="pb-calendar-dot" style={{ background: ev.color ?? 'var(--pb-textDim)' }} />
      {timed && <span className="pb-calendar-time">{format(new Date(ev.start), 'HH:mm')}</span>}
      <span className="pb-calendar-chip-text">{ev.title || '(untitled)'}</span>
    </div>
  )

  const taskChip = (t: TaskRef): JSX.Element => (
    <button
      key={t.id}
      className={`pb-calendar-task ${t.done ? 'done' : ''}`}
      title={t.boardTitle}
      onClick={(e) => {
        e.stopPropagation()
        useWorkspace.getState().revealNode(t.boardId, t.nodeId)
      }}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      {t.text || 'Task'}
    </button>
  )

  const renderDay = (day: string): JSX.Element => {
    const outside = day.slice(0, 7) !== d.cursor.slice(0, 7)
    const isToday = day === today
    const evs = eventsOnDay(d.events, day)
    const ts = d.showTasks ? tasksOnDay(scopedTasks, day) : []
    return (
      <div
        key={day}
        className={`pb-calendar-cell ${outside ? 'outside' : ''} ${isToday ? 'today' : ''}`}
        onDragOver={(e) => {
          if (dragId.current) e.preventDefault()
        }}
        onDrop={(e) => {
          const from = dragId.current
          dragId.current = null
          if (!from) return
          e.preventDefault()
          e.stopPropagation()
          moveEventTo(from, day)
        }}
        onDoubleClick={(e) => addAllDay(day, (e.currentTarget as HTMLElement).getBoundingClientRect())}
      >
        <span className="pb-calendar-daynum">{Number(day.slice(8))}</span>
        <div className="pb-calendar-chips">
          {evs.map((ev) => eventChip(ev))}
          {ts.map(taskChip)}
        </div>
      </div>
    )
  }

  const timedEventsFor = (day: string): CalEvent[] => eventsOnDay(d.events, day).filter((ev) => !ev.allDay)

  const timedBlock = (ev: CalEvent, day: string): JSX.Element => {
    const dayStart = fromYmd(day) ?? new Date()
    const dayEnd = addDays(dayStart, 1)
    const s = Math.max(Date.parse(ev.start), dayStart.getTime())
    const e = Math.min(Date.parse(ev.end || ev.start), dayEnd.getTime())
    const top = Math.max(6 * 60, (s - dayStart.getTime()) / 60000)
    const bottom = Math.min(22 * 60, (e - dayStart.getTime()) / 60000)
    return (
      <div
        key={ev.id}
        className="pb-calendar-timed nodrag"
        draggable
        title={ev.notes || ev.title}
        style={{
          top: ((top - 360) / 60) * HOUR_PX,
          height: Math.max(16, ((bottom - top) / 60) * HOUR_PX),
          background: ev.color ? `color-mix(in srgb, ${ev.color} 32%, transparent)` : undefined,
          borderLeftColor: ev.color ?? 'var(--pb-textDim)'
        }}
        onDragStart={(e) => {
          dragId.current = ev.id
          e.dataTransfer.setData('application/x-planboard-event', ev.id)
          e.dataTransfer.effectAllowed = 'move'
        }}
        onDoubleClick={(e) => {
          e.stopPropagation()
          setEditor({ id: ev.id, rect: (e.currentTarget as HTMLElement).getBoundingClientRect() })
        }}
      >
        <span className="pb-calendar-timed-time">{format(new Date(ev.start), 'HH:mm')}</span>
        <span className="pb-calendar-chip-text">{ev.title || '(untitled)'}</span>
      </div>
    )
  }

  const monthBody = (
    <div className="pb-calendar-grid">
      {DOW.map((n) => (
        <div key={n} className="pb-calendar-dow">
          {n}
        </div>
      ))}
      {monthGrid(d.cursor).map(renderDay)}
    </div>
  )

  const days = weekDays(d.cursor)
  const weekBody = (
    <div className="pb-calendar-week-wrap">
      <div className="pb-calendar-week-head">
        <div className="pb-calendar-gutter" />
        {days.map((day) => (
          <div key={day} className={`pb-calendar-week-dayhead ${day === today ? 'today' : ''}`}>
            {format(fromYmd(day) ?? new Date(), 'EEE')} {Number(day.slice(8))}
          </div>
        ))}
      </div>
      <div className="pb-calendar-allday">
        <div className="pb-calendar-gutter">all day</div>
        {days.map((day) => (
          <div
            key={day}
            className="pb-calendar-allday-col"
            onDragOver={(e) => {
              if (dragId.current) e.preventDefault()
            }}
            onDrop={(e) => {
              const from = dragId.current
              dragId.current = null
              if (!from) return
              e.preventDefault()
              e.stopPropagation()
              moveEventTo(from, day)
            }}
          >
            {eventsOnDay(d.events, day)
              .filter((ev) => ev.allDay)
              .map((ev) => eventChip(ev))}
          </div>
        ))}
      </div>
      <div className="pb-calendar-week-scroll nowheel">
        <div className="pb-calendar-week">
          <div className="pb-calendar-gutter pb-calendar-hours">
            {HOURS.map((h) => (
              <span key={h} className="pb-calendar-hour" style={{ top: (h - 6) * HOUR_PX }}>
                {String(h).padStart(2, '0')}:00
              </span>
            ))}
          </div>
          {days.map((day) => (
            <div
              key={day}
              className="pb-calendar-week-col"
              onDragOver={(e) => {
                if (dragId.current) e.preventDefault()
              }}
              onDrop={(e) => {
                const from = dragId.current
                dragId.current = null
                if (!from) return
                e.preventDefault()
                e.stopPropagation()
                moveEventTo(from, day)
              }}
              onDoubleClick={(e) => {
                const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
                const hour = Math.max(6, Math.min(21, Math.floor(6 + (e.clientY - rect.top) / HOUR_PX)))
                addTimed(day, hour, rect)
              }}
            >
              {timedEventsFor(day).map((ev) => timedBlock(ev, day))}
            </div>
          ))}
        </div>
      </div>
    </div>
  )

  const agendaDays = Array.from({ length: 30 }, (_, i) => addDays(fromYmd(d.cursor) ?? new Date(), i)).map(toYmd)
  const agendaBody = (
    <div className="pb-calendar-agenda nowheel">
      {agendaDays.map((day) => {
        const evs = eventsOnDay(d.events, day)
        const ts = d.showTasks ? tasksOnDay(scopedTasks, day) : []
        if (evs.length === 0 && ts.length === 0) return null
        return (
          <div key={day} className="pb-calendar-agenda-day">
            <div className={`pb-calendar-agenda-head ${day === today ? 'today' : ''}`}>
              {format(fromYmd(day) ?? new Date(), 'EEE, MMM d')}
            </div>
            {evs.map((ev) => eventChip(ev, !ev.allDay))}
            {ts.map(taskChip)}
          </div>
        )
      })}
    </div>
  )

  const editingEvent = editor ? d.events.find((e) => e.id === editor.id) : null

  return (
    <div className="pb-calendar">
      <div className="pb-calendar-head">
        <LiveInput
          className="pb-calendar-title nodrag"
          value={d.title}
          placeholder="Calendar"
          onValue={(v) => update((x) => { x.title = v }, 'title:' + node.id)}
          onKeyDown={(e) => e.stopPropagation()}
        />
        <div className="pb-calendar-nav nodrag">
          <button className="pb-icon-btn" title="Previous" onClick={() => shift(-1)}>
            <ChevronLeft size={15} />
          </button>
          <button className="pb-calendar-today" onClick={goToday}>
            Today
          </button>
          <button className="pb-icon-btn" title="Next" onClick={() => shift(1)}>
            <ChevronRight size={15} />
          </button>
        </div>
        <div className="pb-calendar-seg nodrag">
          {(['month', 'week', 'agenda'] as const).map((v) => (
            <button key={v} className={d.view === v ? 'on' : ''} onClick={() => setView(v)}>
              {v[0].toUpperCase() + v.slice(1)}
            </button>
          ))}
        </div>
        <select className="pb-calendar-scope nodrag" value={scopeKey} onChange={(e) => setScope(e.target.value)}>
          <option value="workspace">Whole workspace</option>
          <option value="board">This board</option>
          {tags.map((t) => (
            <option key={t} value={`tag:${t}`}>
              #{t}
            </option>
          ))}
        </select>
        <button className="pb-icon-btn nodrag" title={d.showTasks ? 'Hide tasks' : 'Show tasks'} onClick={() => update((x) => { x.showTasks = !x.showTasks })}>
          {d.showTasks ? <Eye size={14} /> : <EyeOff size={14} />}
        </button>
      </div>
      <div className="pb-calendar-body">
        {d.view === 'month' ? monthBody : d.view === 'week' ? weekBody : agendaBody}
      </div>
      {editingEvent && editor && (
        <EventEditor
          ev={editingEvent}
          anchor={editor.rect}
          onChange={(p) => patchEvent(editingEvent.id, p, 'ev:' + editingEvent.id)}
          onDelete={() => deleteEvent(editingEvent.id)}
          onClose={() => setEditor(null)}
        />
      )}
    </div>
  )
}

registerNode<CalendarData>({
  type: 'calendar',
  label: 'Calendar',
  icon: CalendarDays,
  category: 'tasks',
  description: 'Month, week and agenda views with events and due tasks.',
  defaultSize: { w: 600, h: 480 },
  minSize: { w: 320, h: 280 },
  dataVersion: 1,
  editable: false,
  createData: () => ({ title: '', view: 'month', cursor: toYmd(new Date()), scope: { kind: 'workspace' }, showTasks: true, events: [] }),
  Component: CalendarView,
  toText: (d) => [d.title || 'Calendar', ...d.events.map((e) => e.title)].filter(Boolean).join('\n')
})
