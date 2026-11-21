/**
 * Pages and panes, as in ClipWorks and VoxWorks: page tabs in the top bar, each page's panes shown and hidden
 * from the toolbar. A page is a view of the workspace store (Overview and Roadmap are both the roadmap view: the
 * Overview tab or a project), so palette commands, links and back/forward that change the view change the page too.
 */
import { useWorkspace, type View } from '../store/workspace'
import { useSettings } from '../store/settings'
import { useRoadmap, type RoadmapSelection } from '../features/roadmap/store'
import { sidePanels, useSidePanel } from './sidePanels'
import { useBrowserPanel } from '../features/browser/BrowserPanel'

export type PageId = 'overview' | 'boards' | 'roadmap' | 'tasks' | 'templates' | 'distribution'
export const PAGES: PageId[] = ['overview', 'boards', 'roadmap', 'tasks', 'templates', 'distribution']

/** Each page's own panes, left to right. BOARDS also lists the docked panels (library, comments, agent, browser). */
export const PANES: Record<PageId, { id: string; title: string }[]> = {
  overview: [{ id: 'overview', title: 'Overview' }],
  boards: [
    { id: 'tree', title: 'Boards' },
    { id: 'canvas', title: 'Canvas' }
  ],
  roadmap: [{ id: 'roadmap', title: 'Roadmap' }],
  tasks: [
    { id: 'lists', title: 'Lists' },
    { id: 'tasks', title: 'Tasks' },
    { id: 'task', title: 'Task' }
  ],
  templates: [
    { id: 'sources', title: 'Sources' },
    { id: 'templates', title: 'Templates' }
  ],
  distribution: [
    { id: 'kits', title: 'Kits' },
    { id: 'kit', title: 'Release kit' }
  ]
}

export function pageOf(view: View, selection: RoadmapSelection): PageId {
  if (view === 'board') return 'boards'
  if (view === 'roadmap') return selection?.kind === 'overview' ? 'overview' : 'roadmap'
  return view
}

export function usePage(): PageId {
  const view = useWorkspace((s) => s.view)
  const overview = useRoadmap((s) => s.selection?.kind === 'overview')
  return pageOf(view, overview ? { kind: 'overview' } : null)
}

export function isPage(v: unknown): v is PageId {
  return typeof v === 'string' && (PAGES as string[]).includes(v)
}

export function goPage(p: PageId): void {
  const ws = useWorkspace.getState()
  const view: View = p === 'boards' ? 'board' : p === 'overview' ? 'roadmap' : p
  if (p === 'overview') useRoadmap.getState().select({ kind: 'overview' })
  if (p === 'roadmap') {
    const r = useRoadmap.getState()
    if (r.selection?.kind === 'overview') r.select(r.lastProject)
  }
  if (ws.view !== view) ws.setView(view)
}

const NONE: string[] = []

/** The panes hidden on a page (saved in settings, so they stay hidden next time). */
export function useHiddenPanes(page: PageId): string[] {
  const h = useSettings((s) => s.settings.hiddenPanes?.[page])
  return Array.isArray(h) ? h : NONE
}

/** One pane tab: whether its pane shows, and what toggling it does. */
export interface PaneTab {
  id: string
  title: string
  shown: boolean
  hint?: string
}

/** Every pane tab of a page, in order. On Boards the docked panels follow the board tree and the canvas. */
export function usePaneTabs(page: PageId): PaneTab[] {
  const hidden = useHiddenPanes(page)
  const side = useSidePanel((s) => s.open)
  const browser = useBrowserPanel((s) => s.open)
  const own = PANES[page].map((p) => ({ ...p, shown: !hidden.includes(p.id) }))
  const extra: PaneTab[] = sidePanels()
    .filter((d) => d.boardOnly === false || page === 'boards')
    .map((d) => ({ id: d.id, title: d.title, shown: side === d.id, hint: d.hotkey ? `${d.title} (${hotkey(d.hotkey)})` : d.title }))
  if (page === 'boards' || browser) extra.push({ id: 'browser', title: 'Browser', shown: browser, hint: 'Side browser' })
  const tabs = [...own, ...extra]
  // A page never goes blank: with everything hidden, its main pane shows anyway.
  if (!tabs.some((t) => t.shown)) {
    const main = tabs.find((t) => t.id === MAIN[page])
    if (main) main.shown = true
  }
  return tabs
}

/** The pane that shows when a page would otherwise be empty. */
const MAIN: Record<PageId, string> = { overview: 'overview', boards: 'canvas', roadmap: 'roadmap', tasks: 'tasks', templates: 'templates', distribution: 'kit' }

function hotkey(h: { key: string; ctrl?: boolean; shift?: boolean }): string {
  return `${h.ctrl ? 'Ctrl+' : ''}${h.shift ? 'Shift+' : ''}${h.key.toUpperCase()}`
}

/** Whether one pane of a page shows (for the views that draw their own panes). */
export function usePaneShown(page: PageId, id: string): boolean {
  return usePaneTabs(page).find((t) => t.id === id)?.shown ?? false
}

/** Shows or hides a pane. The last pane showing on a page stays. */
export function togglePane(page: PageId, id: string, tabs: PaneTab[]): void {
  const tab = tabs.find((t) => t.id === id)
  if (!tab) return
  if (tab.shown && tabs.filter((t) => t.shown).length <= 1) return
  if (id === 'browser') {
    const b = useBrowserPanel.getState()
    if (b.open) b.hide()
    else b.show()
    return
  }
  if (sidePanels().some((d) => d.id === id)) {
    useSidePanel.getState().toggle(id)
    return
  }
  const st = useSettings.getState()
  const hidden = st.settings.hiddenPanes?.[page]
  const cur = Array.isArray(hidden) ? hidden : NONE
  const next = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]
  void st.set({ hiddenPanes: { ...st.settings.hiddenPanes, [page]: next } })
}
