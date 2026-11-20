import { useEffect, useMemo, useRef, useState } from 'react'
import { create } from 'zustand'
import { allCommands, type Command } from './commands'
import { refreshIndex, searchIndex, type SearchHit } from '../search/searchIndex'
import { useWorkspace } from '../../store/workspace'
import { getNodeDef } from '../../nodes/registry'
import { LayoutGrid, CheckSquare, Search, CornerDownLeft } from 'lucide-react'

export const usePalette = create<{ open: boolean; query: string; show(q?: string): void; hide(): void }>((set) => ({
  open: false,
  query: '',
  show: (q = '') => set({ open: true, query: q }),
  hide: () => set({ open: false })
}))

type Row = { kind: 'cmd'; cmd: Command } | { kind: 'hit'; hit: SearchHit }

function score(c: Command, q: string): number {
  const t = (c.title + ' ' + c.section + ' ' + (c.keywords ?? '')).toLowerCase()
  const words = q.toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.every((w) => t.includes(w))) return 0
  return c.title.toLowerCase().startsWith(words[0] ?? '') ? 2 : 1
}

export function Palette(): JSX.Element | null {
  const { open, query, hide } = usePalette()
  const [q, setQ] = useState(query)
  const [idx, setIdx] = useState(0)
  const boards = useWorkspace((s) => s.boards)
  const listRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (open) {
      setQ(query)
      setIdx(0)
      refreshIndex(useWorkspace.getState().boards)
    }
  }, [open, query])

  const rows: Row[] = useMemo(() => {
    if (!open) return []
    const cmds = allCommands()
      .map((c) => ({ c, s: q.trim() ? score(c, q) : 1 }))
      .filter((x) => x.s > 0)
      .sort((a, b) => b.s - a.s)
      .slice(0, q.trim() ? 8 : 12)
      .map((x) => ({ kind: 'cmd' as const, cmd: x.c }))
    if (!q.trim()) {
      const recent = Object.values(boards)
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
        .slice(0, 6)
        .map((b) => ({ kind: 'hit' as const, hit: { kind: 'board' as const, id: 'b:' + b.id, boardId: b.id, title: b.title, snippet: '', score: 0 } }))
      return [...recent, ...cmds]
    }
    refreshIndex(boards)
    const hits = searchIndex.search(q, 30).map((h) => ({ kind: 'hit' as const, hit: h }))
    return [...cmds, ...hits]
  }, [open, q, boards])

  useEffect(() => {
    listRef.current?.querySelector('.on')?.scrollIntoView({ block: 'nearest' })
  }, [idx])

  if (!open) return null

  const choose = (r: Row): void => {
    hide()
    if (r.kind === 'cmd') return r.cmd.run()
    const s = useWorkspace.getState()
    if (r.hit.nodeId) s.revealNode(r.hit.boardId, r.hit.nodeId)
    else s.navigate(r.hit.boardId)
  }

  let lastSection = ''
  return (
    <div className="pb-palette-backdrop" onMouseDown={hide}>
      <div className="pb-palette pb-modal" onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-label="Command palette">
        <div className="pb-palette-input">
          <Search size={16} />
          <input
            autoFocus
            value={q}
            placeholder="Search boards, notes and tasks, or type a command"
            onChange={(e) => {
              setQ(e.target.value)
              setIdx(0)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') hide()
              else if (e.key === 'ArrowDown') {
                e.preventDefault()
                setIdx((i) => Math.min(rows.length - 1, i + 1))
              } else if (e.key === 'ArrowUp') {
                e.preventDefault()
                setIdx((i) => Math.max(0, i - 1))
              } else if (e.key === 'Enter' && rows[idx]) {
                e.preventDefault()
                choose(rows[idx])
              }
            }}
          />
        </div>
        <div className="pb-palette-list" ref={listRef}>
          {rows.length === 0 && <div className="pb-empty-small">No results for “{q}”.</div>}
          {rows.map((r, i) => {
            const section = r.kind === 'cmd' ? 'Commands' : r.hit.kind === 'board' ? 'Boards' : r.hit.kind === 'task' ? 'Tasks' : 'On your boards'
            const head = section !== lastSection ? <div className="pb-palette-section">{section}</div> : null
            lastSection = section
            const on = i === idx
            if (r.kind === 'cmd') {
              return (
                <div key={'c' + r.cmd.id}>
                  {head}
                  <button className={`pb-palette-row ${on ? 'on' : ''}`} onMouseEnter={() => setIdx(i)} onClick={() => choose(r)}>
                    <span className="icon">{r.cmd.icon}</span>
                    <span className="title">{r.cmd.title}</span>
                    {r.cmd.keys && <kbd>{r.cmd.keys}</kbd>}
                    {on && <CornerDownLeft size={13} className="enter" />}
                  </button>
                </div>
              )
            }
            const h = r.hit
            const def = h.nodeType ? getNodeDef(h.nodeType) : undefined
            const Icon = h.kind === 'board' ? LayoutGrid : h.kind === 'task' ? CheckSquare : def?.icon ?? Search
            const boardTitle = boards[h.boardId]?.title ?? ''
            return (
              <div key={h.id}>
                {head}
                <button className={`pb-palette-row ${on ? 'on' : ''}`} onMouseEnter={() => setIdx(i)} onClick={() => choose(r)}>
                  <span className="icon">
                    <Icon size={15} />
                  </span>
                  <span className="title">
                    {h.title}
                    {h.kind !== 'board' && h.snippet && h.snippet !== h.title && <span className="snippet">{h.snippet}</span>}
                  </span>
                  {h.kind !== 'board' && <span className="where">{boardTitle}</span>}
                  {on && <CornerDownLeft size={13} className="enter" />}
                </button>
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
