/**
 * The Spine frame around every page: the spine (app name, app switcher, utilities) on the left, then the top bar (page
 * tabs, readouts, Ctrl K), the toolbar (file actions, page tools, panel toggles) and the status bar. App.tsx lays them
 * out; nothing here knows what a page shows.
 */
import { useEffect, useState } from 'react'
import { FolderOpen, Plus, Settings } from 'lucide-react'
import { groupsOf, projectsIn } from '@shared/roadmap/model'
import { SELF_APP_ID, WORKS_APPS, type AppsAvailable } from '@shared/works'
import { useWorkspace } from '../store/workspace'
import { useSettings } from '../store/settings'
import { notify } from '../store/notices'
import { useRoadmap } from '../features/roadmap/store'
import { useTaskCounts, useAllTasks } from '../features/tasks/useTasks'
import { useKitProject } from '../features/distribution/kit'
import { useTaskListName } from '../features/tasks/TasksView'
import { useRuns } from '../features/agent/runs'
import { useSettingsDialog } from '../features/settings/SettingsDialog'
import { useShortcuts } from '../features/help/Shortcuts'
import { usePalette } from '../features/palette/Palette'
import { exportMenuItems } from '../features/export/exportMenu'
import { runCommand } from '../features/palette/commands'
import { ContextMenu, type MenuItem, type MenuState } from './Menu'
import { promptText } from './dialogs'
import { AppIcon } from './AppIcon'
import { Glyph } from './Glyph'
import { PAGES, goPage, togglePane, usePage, usePaneTabs, type PageId } from './pages'

const PAGE_LABELS: Record<PageId, string> = {
  overview: 'Overview',
  boards: 'Boards',
  roadmap: 'Roadmap',
  tasks: 'Tasks',
  templates: 'Templates',
  distribution: 'Distribution'
}

const clock = (ms: number): string => new Date(ms).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' })

/** Black or white, whichever reads better on a Works colour. */
function onColour(hex: string): string {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
  const l = 0.2126 * r + 0.7152 * g + 0.0722 * b
  return (l + 0.05) / 0.05 >= 1.05 / (l + 0.05) ? '#14171B' : '#FFFFFF'
}

/** The left column: the app's name, the switcher between Works apps, and the utilities (Settings, Help). */
export function Spine(): JSX.Element {
  const [avail, setAvail] = useState<AppsAvailable>({})
  useEffect(() => {
    void window.pb.works.apps().then(setAvail, () => {})
  }, [])
  const open = async (id: string): Promise<void> => {
    const text = await window.pb.works.openApp(id)
    if (text) notify('info', text)
  }
  return (
    <aside className="spine" aria-label="RoadWorks">
      <div className="brand">
        <AppIcon size={30} />
      </div>
      <div className="brand-name">RoadWorks</div>
      <nav className="switcher" aria-label="Works apps">
        {WORKS_APPS.map((a) => {
          const current = a.id === SELF_APP_ID
          return (
            <button
              key={a.id}
              type="button"
              className={`sw${current ? ' current' : ''}${!current && avail[a.id] === false ? ' dim' : ''}`}
              style={{ background: a.colour, color: onColour(a.colour) }}
              title={a.name}
              aria-label={a.name}
              aria-current={current ? 'true' : undefined}
              data-app={a.id}
              onClick={() => !current && void open(a.id)}
            >
              {a.code}
            </button>
          )
        })}
      </nav>
      <div className="utils">
        <button type="button" className="ub" title="Settings (Ctrl+,)" aria-label="Settings" onClick={() => useSettingsDialog.getState().show('general')}>
          <Glyph name="gear" />
        </button>
        <button type="button" className="ub" title="Help: keyboard shortcuts (?)" aria-label="Help" id="help-btn" onClick={() => useShortcuts.getState().show()}>
          <Glyph name="help" />
        </button>
      </div>
    </aside>
  )
}

function Readout({ cap, val, mono, live, title }: { cap: string; val: string; mono?: boolean; live?: boolean; title?: string }): JSX.Element {
  return (
    <div className="readout" title={title ?? val} data-readout={cap.toLowerCase()}>
      <span className="cap">{cap}</span>
      <span className={`val${mono ? ' mono' : ''}${live ? ' live' : ''}`}>{val}</span>
    </div>
  )
}

function BoardReadout(): JSX.Element {
  const title = useWorkspace((s) => (s.currentBoardId ? s.boards[s.currentBoardId]?.title : ''))
  return <Readout cap="Board" val={title || 'Untitled'} />
}

function ProjectReadout(): JSX.Element {
  const doc = useRoadmap((s) => s.roadmap?.doc ?? null)
  const sel = useRoadmap((s) => s.selection)
  let name = 'No projects yet'
  if (doc) {
    const local = sel?.kind === 'local' ? doc.projects[sel.id] : undefined
    const first = [...groupsOf(doc).flatMap(([g]) => projectsIn(doc, g)), ...projectsIn(doc, null)][0]
    name = local?.name ?? first?.[1].name ?? name
  }
  return <Readout cap="Project" val={name} />
}

function ListReadout(): JSX.Element {
  const open = useAllTasks().filter((t) => !t.done && (t.text.trim() || t.due)).length
  return <Readout cap="List" val={useTaskListName()} title={`${open} open task${open === 1 ? '' : 's'} in this workspace`} />
}

function TemplatesReadout(): JSX.Element {
  const title = useWorkspace((s) => s.boards[s.currentBoardId ?? '']?.title)
  return <Readout cap="New boards go in" val={title || 'Untitled'} />
}

function KitReadout(): JSX.Element {
  const doc = useRoadmap((s) => s.roadmap?.doc ?? null)
  const chosen = useKitProject((s) => s.id)
  let val = 'None'
  if (doc) {
    const all = [...groupsOf(doc).flatMap(([g]) => projectsIn(doc, g)), ...projectsIn(doc, null)]
    const hit = all.find(([id]) => id === chosen) ?? all[0]
    if (hit) val = `${hit[1].label || hit[0].toUpperCase()} · ${hit[1].name}`
  }
  return <Readout cap="Kit" val={val} />
}

function PageReadout({ page }: { page: PageId }): JSX.Element {
  switch (page) {
    case 'overview':
      return <Readout cap="Roadmap" val="All projects" />
    case 'boards':
      return <BoardReadout />
    case 'roadmap':
      return <ProjectReadout />
    case 'tasks':
      return <ListReadout />
    case 'templates':
      return <TemplatesReadout />
    case 'distribution':
      return <KitReadout />
  }
}

function AgentsReadout(): JSX.Element {
  const on = useSettings((s) => s.settings.agentsCanEdit)
  const last = useRuns((s) => s.activity[0]?.client)
  const val = last ? `${last} · ${on ? 'on' : 'off'}` : on ? 'On' : 'Off'
  return <Readout cap="Agents" val={val} title={on ? 'Agents can change boards (Settings → Agents)' : 'Agents can read boards but not change them (Settings → Agents)'} />
}

function PageBadge({ page }: { page: PageId }): JSX.Element | null {
  const counts = useTaskCounts()
  if (page === 'tasks' && counts.overdue + counts.today > 0)
    return (
      <span className={`pt-badge${counts.overdue ? ' danger' : ''}`} title={`${counts.overdue} overdue, ${counts.today} due today`}>
        {counts.overdue + counts.today}
      </span>
    )
  return null
}

/** Page tabs, the readouts and the Ctrl K button (it opens the command list RoadWorks already has). */
export function TopBar(): JSX.Element {
  const page = usePage()
  const wsName = useWorkspace((s) => s.meta?.name ?? '')
  return (
    <header className="topbar">
      <nav className="pagetabs" aria-label="Pages">
        {PAGES.map((p) => (
          <button key={p} type="button" className={`tab${page === p ? ' lit' : ''}`} aria-current={page === p ? 'page' : undefined} data-page-tab={p} onClick={() => goPage(p)}>
            {PAGE_LABELS[p]}
            <PageBadge page={p} />
          </button>
        ))}
      </nav>
      <div className="spacer" />
      <Readout cap="Workspace" val={wsName} />
      <PageReadout page={page} />
      <AgentsReadout />
      <button type="button" className="search-cmd" id="cmd-btn" onClick={() => usePalette.getState().show()} title="Search commands (Ctrl+K)">
        <Glyph name="search" />
        <span className="grow">Search commands</span>
        <kbd>Ctrl K</kbd>
      </button>
    </header>
  )
}

/** Places a menu just under a toolbar button. */
function below(e: React.MouseEvent, items: MenuItem[]): MenuState {
  const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
  return { x: r.left, y: r.bottom + 4, items }
}

function workspaceItems(): MenuItem[] {
  return [
    { label: 'Open another workspace…', icon: <FolderOpen size={14} />, run: () => runCommand('workspace.open') },
    { label: 'New workspace…', icon: <Plus size={14} />, run: () => runCommand('workspace.new') },
    { label: 'Show workspace folder', run: () => void window.pb.workspace.reveal() },
    { separator: true },
    { label: 'Settings and themes', icon: <Settings size={14} />, run: () => runCommand('app.settings') }
  ]
}

async function newBoard(): Promise<void> {
  const v = await promptText('New board', { placeholder: 'Board name', okLabel: 'Create' })
  if (!v?.trim()) return
  const s = useWorkspace.getState()
  if (!s.meta) return
  const nb = s.createBoard(s.currentBoardId ?? s.meta.rootBoardId, v.trim())
  s.navigate(nb.id)
}

/** File actions on the left, the current page's own tools in the middle (RoadWorks' pages keep theirs inside the page), the panel toggles on the right. */
export function Toolbar(): JSX.Element {
  const page = usePage()
  const tabs = usePaneTabs(page)
  const [menu, setMenu] = useState<MenuState | null>(null)
  return (
    <div className="toolbar" role="toolbar" aria-label="Actions">
      <div className="tb-group">
        <button type="button" className="tbtn" title="New board inside the current board" onClick={() => void newBoard()}>
          <Glyph name="plus" />
          New board
        </button>
        <button type="button" className="tbtn" title="Open, make or show a workspace" onClick={(e) => setMenu(below(e, workspaceItems()))}>
          <Glyph name="folder" />
          Open workspace
        </button>
        <button
          type="button"
          className="tbtn"
          disabled={page !== 'boards'}
          title={page === 'boards' ? 'Export this board' : 'Open a board to export it'}
          onClick={(e) => setMenu(below(e, exportMenuItems()))}
        >
          <Glyph name="down" />
          Export
        </button>
      </div>
      <div className="tb-group tb-page" />
      <nav className="tb-group panels" aria-label="Panels">
        <span className="tb-label">Panels</span>
        {tabs.map((t) => (
          <button key={t.id} type="button" className={`tab${t.shown ? ' lit' : ''}`} aria-pressed={t.shown} data-pane-tab={t.id} title={t.hint} onClick={() => togglePane(page, t.id, tabs)}>
            {t.title}
          </button>
        ))}
      </nav>
      <ContextMenu menu={menu} onClose={() => setMenu(null)} />
    </div>
  )
}

/** Save state on the left, the Agents chip, and the version. */
export function StatusBar(): JSX.Element {
  const dirty = useWorkspace((s) => Object.keys(s.dirty).length > 0)
  const err = useWorkspace((s) => s.saveError)
  const at = useWorkspace((s) => s.savedAt)
  const agentsOn = useSettings((s) => s.settings.agentsCanEdit)
  const [version, setVersion] = useState('')
  useEffect(() => {
    void window.pb.app.version().then(setVersion)
  }, [])
  const state = err ? 'err' : dirty ? 'busy' : 'ok'
  const text = err ? 'Not saved' : dirty ? 'Saving' : at ? `Saved ${clock(at)}` : 'Saved'
  return (
    <footer className="statusbar">
      <span className={`st-state ${state}`} id="st-saved" data-readout="saved" title={err ? `Not saved, retrying: ${err}` : dirty ? 'Saving' : 'Everything is saved'}>
        <i className="st-dot" />
        {text}
      </span>
      <button
        type="button"
        className={`chip${agentsOn ? ' lit' : ''}`}
        aria-pressed={agentsOn}
        title={agentsOn ? 'Agents can change boards. Click to let them only read.' : 'Agents can only read boards. Click to let them change boards.'}
        onClick={() => void useSettings.getState().set({ agentsCanEdit: !agentsOn })}
      >
        <Glyph name="key" />
        Agents
      </button>
      <span className="spacer" />
      <span className="ver mono">{version}</span>
    </footer>
  )
}
