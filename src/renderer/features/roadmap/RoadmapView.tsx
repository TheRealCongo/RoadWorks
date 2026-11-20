import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ChevronDown, Download, ExternalLink, FileText, GitBranch, LayoutDashboard, Pencil, Plus, Upload } from 'lucide-react'
import { DEFAULT_TITLE, STATUSES, STATUS_LABELS, groupsOf, itemsOf, phasesOf, projectsIn, type RoadmapDoc, type Status } from '@shared/roadmap/model'
import { GithubPanel, RepoChip } from './github'
import { useWorkspace } from '../../store/workspace'
import { notify } from '../../store/notices'
import { promptText } from '../../ui/dialogs'
import { useRoadmap, type RoadmapSelection } from './store'
import { DEFAULT_LOGO, FolderEditor, ItemEditor, PhaseEditor, ProjectEditor, TitleEditor } from './editors'
import { savePlanBoardsNow } from './planBoards'
import { SCROLL_MODES, useAutoScroll, type ScrollMode } from './autoScroll'
import { ensureProjectBoard as ensureProjectBoardFor } from './cardBoards'
import { RoadmapOverview } from './Overview'
import type { OverviewProject } from './overviewStats'
import type { TrackPhase } from './track'
import { exportRoadmapFile, exportRoadmapMarkdown, importRoadmapFile } from './exchange'
import './roadmap.css'

type Editing =
  | { kind: 'item'; id: string | null; phase: string }
  | { kind: 'phase'; id: string | null }
  | { kind: 'project'; id: string | null; group?: string | null }
  | { kind: 'folder'; id: string | null }
  | { kind: 'title' }
  | { kind: 'github' }
  | null

function ago(iso: string | undefined): string {
  const t = iso ? Date.parse(iso) : NaN
  if (!t) return ''
  const s = Math.max(0, (Date.now() - t) / 1000)
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.round(s / 60)} min ago`
  if (s < 86400) return `${Math.round(s / 3600)} h ago`
  if (s < 86400 * 14) return `${Math.round(s / 86400)} d ago`
  return new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
}

const todayLabel = (): string => 'Today · ' + new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })

function localTrack(doc: RoadmapDoc, project: string): { past: TrackPhase[]; future: TrackPhase[] } {
  const conv = ([id, p]: [string, { future: boolean; when?: string; name: string; note?: string }]): TrackPhase => ({
    id,
    future: p.future,
    when: p.when ?? '',
    name: p.name,
    note: p.note ?? '',
    cards: itemsOf(doc, id).map(([cid, c]) => ({ id: cid, s: c.s, t: c.t, d: c.d ?? '', tag: c.tag ?? '', bag: c.bag ?? [], board: c.board || undefined }))
  })
  const { past, future } = phasesOf(doc, project)
  return { past: past.map(conv), future: future.map(conv) }
}

/** One phase: its header (the dot folds it), then its cards, which drift on their own when they overflow. */
function PhaseColumn({
  ph,
  hidden,
  readOnly,
  collapsed,
  scrollMode,
  onToggle,
  onEditPhase,
  onEditCard,
  onAddCard,
  boardTitle,
  onOpenBoard
}: {
  ph: TrackPhase
  hidden: Set<string>
  readOnly: boolean
  collapsed: boolean
  scrollMode: ScrollMode
  onToggle(): void
  onEditPhase(): void
  onEditCard(id: string): void
  onAddCard(): void
  boardTitle(id: string): string | null
  onOpenBoard(id: string): void
}): JSX.Element {
  const list = useRef<HTMLDivElement>(null)
  useAutoScroll(list, collapsed ? 'off' : scrollMode)
  const visible = ph.cards.filter((c) => !hidden.has(c.s))
  const dot = (
    <button
      className="rm-dot"
      aria-expanded={!collapsed}
      aria-label={`${collapsed ? 'Expand' : 'Collapse'} phase ${ph.name}`}
      title={collapsed ? 'Expand this phase' : 'Collapse this phase'}
      onClick={onToggle}
    />
  )
  if (collapsed)
    return (
      <section className={`rm-col collapsed ${ph.future ? 'future' : ''}`}>
        <header className="rm-col-head">
          {dot}
          <button className="rm-fold" onClick={onToggle} title="Expand this phase">
            <span className="rm-fold-name">{ph.name}</span>
            <span className="rm-fold-count">{ph.cards.length}</span>
          </button>
        </header>
      </section>
    )
  return (
    <section className={`rm-col ${ph.future ? 'future' : ''} ${scrollMode !== 'off' ? 'capped' : ''}`}>
      <header className="rm-col-head">
        {dot}
        <div className="rm-when">{ph.when || ' '}</div>
        <h2>{ph.name}</h2>
        {ph.note && <p>{ph.note}</p>}
        {!readOnly && (
          <button className="rm-edit" onClick={onEditPhase} aria-label={`Edit phase ${ph.name}`}>
            Edit
          </button>
        )}
      </header>
      <div className="rm-cards" ref={list}>
        {visible.map((c) => {
          const board = c.board ? boardTitle(c.board) : null
          const body = (
            <>
              <div className="rm-row">
                <span className={`rm-pip s-${c.s}`} />
                <h3>{c.t}</h3>
              </div>
              {c.d && <p>{c.d}</p>}
              {c.bag.length > 0 && (
                <div className="rm-bag">
                  {c.bag.map((b, i) => (
                    <span key={i}>{b}</span>
                  ))}
                </div>
              )}
              {c.tag && <div className={`rm-tag s-${c.s}`}>{c.tag}</div>}
              {c.board && board !== null && (
                <button
                  className="rm-card-board"
                  title="Open the linked board"
                  onClick={(e) => {
                    e.stopPropagation()
                    onOpenBoard(c.board!)
                  }}
                >
                  <LayoutDashboard size={11} /> {board}
                </button>
              )}
            </>
          )
          return readOnly ? (
            <article key={c.id} data-card={c.id} className={`rm-card s-${c.s}`}>
              {body}
            </article>
          ) : (
            <div
              key={c.id}
              data-card={c.id}
              role="button"
              tabIndex={0}
              className={`rm-card s-${c.s}`}
              onClick={() => onEditCard(c.id)}
              onKeyDown={(e) => {
                if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                  e.preventDefault()
                  onEditCard(c.id)
                }
              }}
            >
              {body}
            </div>
          )
        })}
        {!visible.length && <div className="rm-empty">{ph.cards.length ? 'Nothing here with the current filter.' : 'No cards yet.'}</div>}
      </div>
      {!readOnly && (
        <button className="rm-add" onClick={onAddCard}>
          + Add item
        </button>
      )}
    </section>
  )
}

function Dropdown({ id, label, sub, lit, open, onToggle, children }: { id: string; label: string; sub: string; lit: boolean; open: boolean; onToggle(): void; children: React.ReactNode }): JSX.Element {
  const menu = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const m = menu.current
    if (!m) return
    m.style.left = ''
    const r = m.getBoundingClientRect()
    if (r.right > window.innerWidth - 8) m.style.left = `${Math.round(window.innerWidth - 8 - r.right)}px`
  }, [open])
  return (
    <div className={`rm-folder ${open ? 'open' : ''}`}>
      <button id={`rm-folder-${id}`} className={`rm-tab ${lit ? 'lit' : ''}`} aria-haspopup="menu" aria-expanded={open} onClick={onToggle}>
        <span>{label}</span>
        <small>{sub}</small>
        <ChevronDown size={14} className="rm-caret" />
      </button>
      {open && (
        <div className="rm-menu" role="menu" ref={menu}>
          {children}
        </div>
      )}
    </div>
  )
}

export function RoadmapView(): JSX.Element {
  const roadmap = useRoadmap((s) => s.roadmap)
  const selection = useRoadmap((s) => s.selection)
  const hidden = useRoadmap((s) => s.hidden)
  const select = useRoadmap((s) => s.select)
  const toggleHidden = useRoadmap((s) => s.toggleHidden)
  const collapsed = useRoadmap((s) => s.collapsed)
  const toggleCollapsed = useRoadmap((s) => s.toggleCollapsed)
  const scrollMode = useRoadmap((s) => s.scrollMode)
  const setScrollMode = useRoadmap((s) => s.setScrollMode)
  const boards = useWorkspace((s) => s.boards)
  const meta = useWorkspace((s) => s.meta)
  const [openMenu, setOpenMenu] = useState<string | null>(null)
  const [editing, setEditing] = useState<Editing>(null)
  const wrap = useRef<HTMLDivElement>(null)
  const scrolledFor = useRef<string>('')

  const doc = roadmap?.doc ?? null
  const folders = doc ? groupsOf(doc) : []
  const orphans = doc ? projectsIn(doc, null) : []
  const allLocal = doc ? [...folders.flatMap(([g]) => projectsIn(doc, g)), ...orphans] : []

  // Resolve the selection: keep it if it still exists, else the first project.
  let sel: RoadmapSelection = selection
  if (sel?.kind === 'local' && !(doc && doc.projects[sel.id])) sel = null
  if (!sel && allLocal.length) sel = { kind: 'local', id: allLocal[0][0] }
  const projId = sel?.kind === 'local' ? sel.id : null
  const project = projId && doc ? doc.projects[projId] : null
  const readOnly = !!roadmap?.error
  const repo = project?.repo ?? ''

  // The Overview tab: every project the folders list, in folder order.
  const overview = sel?.kind === 'overview'
  const overviewProjects = useMemo((): OverviewProject[] => {
    if (!overview || !doc) return []
    const local = (id: string, folder: string): OverviewProject => {
      const p = doc.projects[id]
      return { key: `l:${id}`, sel: { kind: 'local', id }, label: p.label || id.toUpperCase(), name: p.name, folder, ...localTrack(doc, id) }
    }
    return [...folders.flatMap(([gid, g]) => projectsIn(doc, gid).map(([id]) => local(id, g.name))), ...orphans.map(([id]) => local(id, 'Other'))]
    // folders and orphans are derived from doc.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [overview, doc])

  const track = useMemo(() => (doc && projId ? localTrack(doc, projId) : { past: [], future: [] }), [doc, projId])

  const counts = useMemo(() => {
    const c: Record<string, number> = Object.fromEntries(STATUSES.map((s) => [s, 0]))
    for (const ph of [...track.past, ...track.future]) for (const card of ph.cards) c[card.s]++
    return c
  }, [track])

  const latest = useMemo(() => {
    if (!doc) return ''
    let l = ''
    for (const r of [...Object.values(doc.items), ...Object.values(doc.phases), ...Object.values(doc.projects)]) if (r?.updatedAt && r.updatedAt > l) l = r.updatedAt
    return l
  }, [doc])

  // Close a dropdown on outside click or Escape.
  useEffect(() => {
    if (!openMenu) return
    const down = (e: MouseEvent): void => {
      if (!(e.target as HTMLElement).closest('.rm-folder')) setOpenMenu(null)
    }
    const key = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setOpenMenu(null)
    }
    window.addEventListener('mousedown', down)
    window.addEventListener('keydown', key)
    return () => {
      window.removeEventListener('mousedown', down)
      window.removeEventListener('keydown', key)
    }
  }, [openMenu])

  // Start at the Today line the first time each project is shown.
  const selKey = projId ? `l:${projId}` : ''
  useLayoutEffect(() => {
    const w = wrap.current
    if (!w || !selKey || scrolledFor.current === selKey) return
    const today = w.querySelector<HTMLElement>('.rm-today')
    const col = w.querySelector<HTMLElement>('.rm-col')
    if (!today || !col) return
    scrolledFor.current = selKey
    w.scrollLeft = Math.max(0, today.offsetLeft - Math.min(w.clientWidth * 0.5, col.offsetWidth * 2))
  })

  // The Overview asked for one card: bring it into view and flash it once.
  const highlight = useRoadmap((s) => s.highlight)
  useEffect(() => {
    if (!highlight) return
    const t = setTimeout(() => {
      const el = wrap.current?.querySelector<HTMLElement>(`[data-card="${CSS.escape(highlight)}"]`)
      if (el) {
        el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'smooth' })
        el.classList.add('rm-flash')
        setTimeout(() => el.classList.remove('rm-flash'), 1800)
      }
      useRoadmap.getState().setHighlight(null)
    }, 200)
    return () => clearTimeout(t)
  }, [highlight, selKey])

  const pick = (s: RoadmapSelection): void => {
    select(s)
    setOpenMenu(null)
  }

  // ---- project board and plan boards
  const projectBoard = project?.boardId && boards[project.boardId] ? boards[project.boardId] : null
  const planBoards = projectBoard ? Object.values(boards).filter((b) => b.parentBoardId === projectBoard.id && !meta?.archived.includes(b.id)) : []
  const ensureProjectBoard = async (): Promise<string | null> => (projId ? ensureProjectBoardFor(projId) : null)
  const openProjectBoard = async (): Promise<void> => {
    const id = await ensureProjectBoard()
    if (id) useWorkspace.getState().navigate(id)
  }
  const newPlanBoard = async (): Promise<void> => {
    const name = await promptText('New plan board', { placeholder: 'Plan board name', okLabel: 'Create' })
    if (!name?.trim()) return
    const parent = await ensureProjectBoard()
    if (!parent) return
    const s = useWorkspace.getState()
    const b = s.createBoard(parent, name.trim())
    if (project?.folder && projId) setTimeout(() => void savePlanBoardsNow(projId), 1500)
    s.navigate(b.id)
  }

  const boardTitle = (id: string): string | null => (boards[id] && !meta?.archived.includes(id) ? boards[id].title : null)

  // ---- empty states
  const noWorkspaceRoadmap = !roadmap
  const noFolders = !!doc && !folders.length && !orphans.length
  const noProjects = !!doc && !allLocal.length

  const title = doc?.title || DEFAULT_TITLE
  const logo = doc?.logo || DEFAULT_LOGO

  const column = (ph: TrackPhase): JSX.Element => (
    <PhaseColumn
      key={ph.id}
      ph={ph}
      hidden={hidden}
      readOnly={readOnly}
      collapsed={collapsed.has(ph.id)}
      scrollMode={scrollMode}
      onToggle={() => toggleCollapsed(ph.id)}
      boardTitle={boardTitle}
      onOpenBoard={(id) => useWorkspace.getState().navigate(id)}
      onEditPhase={() => setEditing({ kind: 'phase', id: ph.id })}
      onEditCard={(id) => setEditing({ kind: 'item', id, phase: ph.id })}
      onAddCard={() => setEditing({ kind: 'item', id: null, phase: ph.id })}
    />
  )

  return (
    <div className="rm-view">
      <header className="rm-top">
        <button className="rm-brand" disabled={!doc || !!roadmap?.error} onClick={() => setEditing({ kind: 'title' })} title="Change the roadmap's name and logo">
          <img className="rm-logo" src={logo} alt="" />
          <span>
            <span className="rm-brand-name">{title}</span>
            <span className="rm-brand-sub">Development Roadmap</span>
          </span>
        </button>
        <nav className="rm-folders" aria-label="Folders">
          {doc && (
            <button className={`rm-tab ov ${overview ? 'lit' : ''}`} aria-current={overview ? 'page' : undefined} onClick={() => pick({ kind: 'overview' })}>
              <span>Overview</span>
              <small>All projects</small>
            </button>
          )}
          {folders.map(([gid, g]) => {
            const list = projectsIn(doc!, gid)
            const cur = list.find(([id]) => id === projId)
            const total = list.length
            return (
              <Dropdown
                key={gid}
                id={gid}
                label={g.name}
                sub={cur ? `${cur[1].label || cur[0].toUpperCase()} · ${cur[1].name}` : `${total} project${total === 1 ? '' : 's'}`}
                lit={!!cur}
                open={openMenu === gid}
                onToggle={() => setOpenMenu(openMenu === gid ? null : gid)}
              >
                {!total && <div className="rm-menu-empty">No projects in this folder yet.</div>}
                {list.map(([id, p]) => (
                  <button key={id} role="menuitem" aria-current={id === projId} onClick={() => pick({ kind: 'local', id })}>
                    <span className="rm-m-label">{p.label || id.toUpperCase()}</span>
                    <span className="rm-m-name">{p.name}</span>
                  </button>
                ))}
                {!roadmap?.error && (
                  <>
                    <div className="rm-menu-sep" />
                    <button role="menuitem" className="rm-m-act" onClick={() => (setOpenMenu(null), setEditing({ kind: 'project', id: null, group: gid }))}>
                      + New project
                    </button>
                    <button role="menuitem" className="rm-m-act" onClick={() => (setOpenMenu(null), setEditing({ kind: 'folder', id: gid }))}>
                      Edit folder
                    </button>
                  </>
                )}
              </Dropdown>
            )
          })}
          {orphans.length > 0 && (
            <Dropdown id="__other" label="Other" sub={`${orphans.length} project${orphans.length === 1 ? '' : 's'}`} lit={orphans.some(([id]) => id === projId)} open={openMenu === '__other'} onToggle={() => setOpenMenu(openMenu === '__other' ? null : '__other')}>
              {orphans.map(([id, p]) => (
                <button key={id} role="menuitem" aria-current={id === projId} onClick={() => pick({ kind: 'local', id })}>
                  <span className="rm-m-label">{p.label || id.toUpperCase()}</span>
                  <span className="rm-m-name">{p.name}</span>
                </button>
              ))}
            </Dropdown>
          )}
          {doc && !roadmap?.error && (
            <button className="rm-tab add" title="New folder" aria-label="New folder" onClick={() => setEditing({ kind: 'folder', id: null })}>
              <Plus size={18} />
            </button>
          )}
        </nav>
        <div className="rm-status-line">
          {doc && (
            <span className="rm-share" role="group" aria-label="Export and import">
              {!roadmap?.error && (
                <button className="rm-link" onClick={() => void importRoadmapFile()} title="Add a roadmap or project someone exported (.roadmap.json). Nothing here is overwritten.">
                  <Upload size={12} /> Import roadmap…
                </button>
              )}
              <button className="rm-link" onClick={() => void exportRoadmapFile()} title="Save the whole roadmap as a .roadmap.json another RoadWorks can import">
                <Download size={12} /> Export roadmap…
              </button>
              <button className="rm-link" onClick={() => void exportRoadmapMarkdown()} title="Save the roadmap as Markdown for reading">
                <FileText size={12} /> Markdown…
              </button>
            </span>
          )}
          {roadmap?.error ? <span className="bad">⚠ roadmap.json error</span> : latest ? <span>Last change {ago(latest)}</span> : null}
        </div>
      </header>

      <main className="rm-page">
        {noWorkspaceRoadmap ? (
          <p className="rm-notice">Open a workspace to see its roadmap.</p>
        ) : overview ? (
          <RoadmapOverview
            title={title}
            projects={overviewProjects}
            onOpenProject={(p) => select(p.sel)}
            onOpenCard={(p, cardId) => {
              select(p.sel)
              useRoadmap.getState().setHighlight(cardId)
            }}
          />
        ) : (
          <>
            <section className="rm-intro">
              <div className="rm-intro-row">
                <h1>{project ? project.name : noFolders ? 'No folders yet' : 'No projects yet'}</h1>
                {project && !readOnly && (
                  <button className="rm-link" onClick={() => setEditing({ kind: 'project', id: projId })}>
                    <Pencil size={12} /> Edit project
                  </button>
                )}
                {project && projId && (
                  <button className="rm-link" onClick={() => void exportRoadmapFile(projId)} title="Save this project with its phases and cards as a .roadmap.json another RoadWorks can import">
                    <Download size={12} /> Export project…
                  </button>
                )}
                {project && (repo || project.folder) && (
                  <button className="rm-link" onClick={() => setEditing({ kind: 'github' })} title="Releases, merged pull requests, issues and commits since you last looked">
                    <GitBranch size={12} /> Check GitHub
                  </button>
                )}
                {repo && <RepoChip repo={repo} />}
              </div>
              {project?.desc && <p className="rm-desc">{project.desc}</p>}
              {project && !readOnly && (
                <div className="rm-boards">
                  <button className="pb-btn small" onClick={() => void openProjectBoard()}>
                    <LayoutDashboard size={13} /> {projectBoard ? 'Open project board' : 'Make a project board'}
                  </button>
                  <button className="pb-btn small" onClick={() => void newPlanBoard()}>
                    <Plus size={13} /> Plan board
                  </button>
                  {planBoards.map((b) => (
                    <button key={b.id} className="rm-chip" onClick={() => useWorkspace.getState().navigate(b.id)} title="Open this plan board">
                      {b.title} <ExternalLink size={11} />
                    </button>
                  ))}
                  <span className="rm-meta">{project.folder ? `Plan boards are also saved to ${project.folder}` : 'Plan boards stay in RoadWorks. Edit project to also save them to a folder.'}</span>
                </div>
              )}
            </section>

            {roadmap?.error && <p className="rm-notice">{roadmap.error} Showing the last good version; editing is paused until the file is fixed.</p>}

            {noProjects && (
              <section className="rm-empty-state">
                <p>
                  {noFolders
                    ? 'Start by clicking the name in the top-left corner to set your roadmap\'s name and logo. Then make a folder for each game or area of work and add projects inside it. Agents connected to RoadWorks can build the roadmap for you too.'
                    : 'Open a folder above and choose + New project, or ask a connected agent to add projects for you.'}
                </p>
                <div className="rm-empty-actions">
                  <button className="pb-btn primary" onClick={() => setEditing(noFolders ? { kind: 'folder', id: null } : { kind: 'project', id: null, group: folders[0]?.[0] ?? null })}>
                    {noFolders ? '+ New folder' : '+ New project'}
                  </button>
                  {noFolders && (
                    <button className="pb-btn" onClick={() => void window.pb.roadmap.importFile().then((ok) => ok && notify('ok', 'Roadmap imported.'), (e) => notify('warn', String(e.message)))}>
                      <Upload size={14} /> Import a roadmap file…
                    </button>
                  )}
                  {!roadmap?.error && (
                    <button className="pb-btn" onClick={() => void importRoadmapFile()}>
                      <Upload size={14} /> Import an exported roadmap…
                    </button>
                  )}
                </div>
              </section>
            )}

            {project && (
              <>
                <div className="rm-readout" aria-label="Status filter">
                  {STATUSES.filter((k) => counts[k]).map((k) => (
                    <button key={k} className="rm-chip-filter" aria-pressed={!hidden.has(k)} onClick={() => toggleHidden(k)}>
                      <span className={`rm-pip s-${k}`} />
                      <span>{STATUS_LABELS[k]}</span>
                      <span className="rm-count">{counts[k]}</span>
                    </button>
                  ))}
                </div>
                <p className="rm-legend">
                  <b>Done</b> = finished and verified. <b>Needs test</b> = built, waiting on a check. <b>Open</b> = a bug or a decision still owed. The tag under a card shows the strongest proof so far.
                  {!readOnly && ' Click any card or phase to change it.'}
                </p>
                <div className="rm-trackbar">
                  <span className="rm-hint">History runs left of the Today line, plans run right. Click a phase's dot to fold it.</span>
                  <label className="rm-scroll-pick" title="How phases with more cards than fit move on their own. Scrolling with the mouse takes over.">
                    Long phases
                    <select value={scrollMode} onChange={(e) => setScrollMode(e.target.value as ScrollMode)}>
                      {SCROLL_MODES.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  {!readOnly && (
                    <button className="pb-btn small" onClick={() => setEditing({ kind: 'phase', id: null })}>
                      <Plus size={13} /> Phase
                    </button>
                  )}
                  <button className="pb-btn small ghost" onClick={() => wrap.current?.scrollTo({ left: 0, behavior: 'smooth' })}>From the start</button>
                  <button
                    className="pb-btn small ghost"
                    onClick={() => {
                      scrolledFor.current = ''
                      const w = wrap.current
                      const today = w?.querySelector<HTMLElement>('.rm-today')
                      const col = w?.querySelector<HTMLElement>('.rm-col')
                      if (w && today && col) w.scrollTo({ left: Math.max(0, today.offsetLeft - Math.min(w.clientWidth * 0.5, col.offsetWidth * 2)), behavior: 'smooth' })
                    }}
                  >
                    Jump to today
                  </button>
                </div>
                {!track.past.length && !track.future.length ? (
                  <p className="rm-notice">{readOnly ? 'This project has no phases yet.' : 'This project has no phases yet. Click + Phase to add the first one.'}</p>
                ) : (
                  <div className="rm-wrap" ref={wrap}>
                    <div className="rm-track">
                      {track.past.map(column)}
                      <div className="rm-today" role="separator" aria-label="Today">
                        <span>{todayLabel()}</span>
                      </div>
                      {track.future.map(column)}
                    </div>
                  </div>
                )}
              </>
            )}
          </>
        )}
      </main>

      {doc && editing?.kind === 'item' && projId && <ItemEditor doc={doc} project={projId} itemId={editing.id} phaseId={editing.phase} onClose={() => setEditing(null)} />}
      {doc && editing?.kind === 'phase' && projId && <PhaseEditor doc={doc} project={projId} phaseId={editing.id} onClose={() => setEditing(null)} />}
      {doc && editing?.kind === 'project' && (
        <ProjectEditor doc={doc} projectId={editing.id} groupId={editing.group} onClose={() => setEditing(null)} onCreated={(id) => select({ kind: 'local', id })} />
      )}
      {editing?.kind === 'github' && projId && <GithubPanel project={projId} onClose={() => setEditing(null)} />}
      {doc && editing?.kind === 'folder' && <FolderEditor doc={doc} folderId={editing.id} onClose={() => setEditing(null)} />}
      {doc && editing?.kind === 'title' && <TitleEditor doc={doc} onClose={() => setEditing(null)} />}
    </div>
  )
}
