/** The Boards pane: the workspace's board tree (drag to reorder or nest), a board finder, and archived boards. */
import { useMemo, useState } from 'react'
import { ChevronRight, LayoutGrid, Plus, Archive, MoreHorizontal, Undo2, Trash2 } from 'lucide-react'
import type { Board } from '@shared/model'
import { useWorkspace } from '../store/workspace'
import { ContextMenu, type MenuState } from './Menu'
import { promptText, confirmDialog } from './dialogs'
import { Glyph } from './Glyph'

function childrenOf(boards: Record<string, Board>, order: Record<string, string[]>, parentId: string, archived: Set<string>): Board[] {
  const kids = Object.values(boards).filter((b) => b.parentBoardId === parentId && !archived.has(b.id))
  const ord = order[parentId] ?? []
  return kids.sort((a, b) => {
    const ia = ord.indexOf(a.id)
    const ib = ord.indexOf(b.id)
    if (ia !== -1 || ib !== -1) return (ia === -1 ? 1e9 : ia) - (ib === -1 ? 1e9 : ib)
    return a.createdAt.localeCompare(b.createdAt)
  })
}

export function boardMenu(b: Board, isRoot: boolean): MenuState['items'] {
  const s = useWorkspace.getState()
  return [
    { label: 'Open', run: () => s.navigate(b.id) },
    {
      label: 'Rename',
      run: async () => {
        const v = await promptText('Rename board', { value: b.title })
        if (v && v.trim()) s.change(b.id, (d) => { d.title = v.trim() })
      }
    },
    {
      label: 'New board inside',
      run: async () => {
        const v = await promptText('New board', { placeholder: 'Board name', okLabel: 'Create' })
        if (v && v.trim()) {
          const nb = s.createBoard(b.id, v.trim())
          s.navigate(nb.id)
        }
      }
    },
    ...(isRoot ? [] : [{ separator: true }, { label: 'Archive', run: () => s.archiveBoard(b.id) }])
  ]
}

function TreeRow({ b, depth, boards, order, archived, current, open, toggle, onMenu }: {
  b: Board
  depth: number
  boards: Record<string, Board>
  order: Record<string, string[]>
  archived: Set<string>
  current: string | null
  open: Set<string>
  toggle(id: string): void
  onMenu(e: React.MouseEvent, b: Board): void
}): JSX.Element {
  const kids = childrenOf(boards, order, b.id, archived)
  const isOpen = open.has(b.id)
  const [drop, setDrop] = useState<'before' | 'inside' | 'after' | null>(null)
  const zone = (e: React.DragEvent): 'before' | 'inside' | 'after' => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
    const f = (e.clientY - r.top) / r.height
    if (depth === 0) return 'inside'
    return f < 0.28 ? 'before' : f > 0.72 ? 'after' : 'inside'
  }
  return (
    <>
      <div
        draggable={depth > 0}
        onDragStart={(e) => {
          e.dataTransfer.setData('application/x-planboard-board', b.id)
          e.dataTransfer.effectAllowed = 'move'
        }}
        onDragOver={(e) => {
          if (!e.dataTransfer.types.includes('application/x-planboard-board')) return
          e.preventDefault()
          setDrop(zone(e))
        }}
        onDragLeave={() => setDrop(null)}
        onDrop={(e) => {
          const id = e.dataTransfer.getData('application/x-planboard-board')
          const z = zone(e)
          setDrop(null)
          if (!id || id === b.id) return
          e.preventDefault()
          const s = useWorkspace.getState()
          if (z === 'inside') s.moveBoard(id, b.id)
          else {
            const parent = b.parentBoardId ?? s.meta!.rootBoardId
            const sibs = childrenOf(s.boards, s.meta!.boardOrder, parent, new Set(s.meta!.archived)).map((x) => x.id).filter((x) => x !== id)
            const i = sibs.indexOf(b.id)
            s.moveBoard(id, parent, z === 'before' ? b.id : sibs[i + 1])
          }
        }}
        className={`pb-tree-row ${current === b.id ? 'on' : ''} ${drop ? 'drop-' + drop : ''}`}
        style={{ paddingLeft: 8 + depth * 14 }}
        onClick={() => useWorkspace.getState().navigate(b.id)}
        onContextMenu={(e) => onMenu(e, b)}
        title={b.title}
      >
        <button
          className={`pb-tree-twist ${kids.length ? '' : 'none'} ${isOpen ? 'open' : ''}`}
          onClick={(e) => {
            e.stopPropagation()
            toggle(b.id)
          }}
          aria-label={isOpen ? 'Collapse' : 'Expand'}
        >
          <ChevronRight size={13} />
        </button>
        <LayoutGrid size={14} className="pb-tree-icon" />
        <span className="pb-tree-name">{b.title || 'Untitled'}</span>
        <button className="pb-tree-more" onClick={(e) => { e.stopPropagation(); onMenu(e, b) }} aria-label="Board options">
          <MoreHorizontal size={14} />
        </button>
      </div>
      {isOpen &&
        kids.map((k) => (
          <TreeRow key={k.id} b={k} depth={depth + 1} boards={boards} order={order} archived={archived} current={current} open={open} toggle={toggle} onMenu={onMenu} />
        ))}
    </>
  )
}

/** Archived boards: open, restore or delete for good (a copy stays in the snapshots folder). */
function ArchivedRows({ ids, boards }: { ids: string[]; boards: Record<string, Board> }): JSX.Element {
  return (
    <>
      {ids
        .filter((id) => boards[id])
        .map((id) => (
          <div key={id} className="pb-tree-row archived" style={{ paddingLeft: 22 }} onClick={() => useWorkspace.getState().navigate(id)}>
            <span className="pb-tree-name">{boards[id].title}</span>
            <button className="pb-tree-more" title="Restore" onClick={(e) => { e.stopPropagation(); useWorkspace.getState().restoreBoard(id) }}>
              <Undo2 size={13} />
            </button>
            <button
              className="pb-tree-more"
              title="Delete permanently"
              onClick={async (e) => {
                e.stopPropagation()
                const kids = Object.values(boards).filter((b) => b.parentBoardId === id).length
                if (await confirmDialog(`Delete “${boards[id].title}” permanently?`, { body: `A copy is kept in the workspace’s snapshots folder.${kids ? ` The ${kids} board${kids === 1 ? '' : 's'} inside it move${kids === 1 ? 's' : ''} up one level.` : ''}`, okLabel: 'Delete', danger: true }))
                  await useWorkspace.getState().deleteBoardForever(id)
              }}
            >
              <Trash2 size={13} />
            </button>
          </div>
        ))}
    </>
  )
}

export function BoardsPane(): JSX.Element | null {
  const meta = useWorkspace((s) => s.meta)
  const boards = useWorkspace((s) => s.boards)
  const current = useWorkspace((s) => s.currentBoardId)
  const view = useWorkspace((s) => s.view)
  const [menu, setMenu] = useState<MenuState | null>(null)
  const [showArchived, setShowArchived] = useState(false)
  const [q, setQ] = useState('')
  // Keep the path to the current board expanded.
  const [manual, setManual] = useState<Record<string, boolean>>({})
  const open = useMemo(() => {
    const s = new Set<string>()
    if (meta) s.add(meta.rootBoardId)
    let b = current ? boards[current] : undefined
    while (b?.parentBoardId) {
      s.add(b.parentBoardId)
      b = boards[b.parentBoardId]
    }
    for (const [k, v] of Object.entries(manual)) v ? s.add(k) : s.delete(k)
    return s
  }, [meta, boards, current, manual])
  if (!meta) return null
  const root = boards[meta.rootBoardId]
  const archived = new Set(meta.archived)
  const live = Object.values(boards).filter((b) => !archived.has(b.id))
  const words = q.toLowerCase().split(/\s+/).filter(Boolean)
  const found = words.length ? live.filter((b) => words.every((w) => (b.title || 'Untitled').toLowerCase().includes(w))).sort((a, b) => a.title.localeCompare(b.title)) : []
  const onMenu = (e: React.MouseEvent, b: Board): void => {
    e.preventDefault()
    setMenu({ x: e.clientX, y: e.clientY, items: boardMenu(b, b.id === meta.rootBoardId) })
  }
  return (
    <section className="pane pb-tree-pane" data-pane="tree" aria-label="Boards">
      <div className="pane-head">
        <span className="title">Boards</span>
        <span className="badge">{live.length}</span>
        <span className="grow" />
        <button
          className="pb-icon-btn"
          title="New board inside the current board"
          aria-label="New board"
          onClick={async () => {
            const v = await promptText('New board', { placeholder: 'Board name', okLabel: 'Create' })
            if (v && v.trim()) {
              const s = useWorkspace.getState()
              const nb = s.createBoard(s.currentBoardId ?? meta.rootBoardId, v.trim())
              s.navigate(nb.id)
            }
          }}
        >
          <Plus size={15} />
        </button>
      </div>
      <div className="pane-body pb-tree">
        <label className="searchbox wide">
          <Glyph name="search" />
          <input
            className="field"
            placeholder="Find a board"
            aria-label="Find a board"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setQ('')
              if (e.key === 'Enter' && found[0]) useWorkspace.getState().navigate(found[0].id)
              e.stopPropagation()
            }}
          />
        </label>
        <div className="section-head">
          <span className="clip">{meta.name || 'Workspace'}</span>
          <span className="n mono">{words.length ? `${found.length} / ${live.length}` : live.length}</span>
        </div>
        {words.length > 0 ? (
          <>
            {found.map((b) => (
              <div key={b.id} className={`pb-tree-row ${view === 'board' && current === b.id ? 'on' : ''}`} style={{ paddingLeft: 8 }} onClick={() => useWorkspace.getState().navigate(b.id)} onContextMenu={(e) => onMenu(e, b)} title={b.title}>
                <LayoutGrid size={14} className="pb-tree-icon" />
                <span className="pb-tree-name">{b.title || 'Untitled'}</span>
                {b.parentBoardId && boards[b.parentBoardId] && <span className="pb-tree-in">{boards[b.parentBoardId].title}</span>}
              </div>
            ))}
            {!found.length && <p className="pb-tree-none">No board is called that.</p>}
          </>
        ) : (
          root && (
            <TreeRow
              b={root}
              depth={0}
              boards={boards}
              order={meta.boardOrder}
              archived={archived}
              current={view === 'board' ? current : null}
              open={open}
              toggle={(id) => setManual((m) => ({ ...m, [id]: !open.has(id) }))}
              onMenu={onMenu}
            />
          )
        )}
        {meta.archived.length > 0 && (
          <>
            <button className="section-head pb-side-archived" onClick={() => setShowArchived((v) => !v)} aria-expanded={showArchived}>
              <Archive size={13} />
              <span>Archived</span>
              <span className="n mono">{meta.archived.length}</span>
              <ChevronRight size={12} className={showArchived ? 'open' : ''} />
            </button>
            {showArchived && <ArchivedRows ids={meta.archived} boards={boards} />}
          </>
        )}
      </div>
      <ContextMenu menu={menu} onClose={() => setMenu(null)} />
    </section>
  )
}
