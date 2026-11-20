import { useCallback, useEffect, useState } from 'react'
import { ReactFlowProvider } from '@xyflow/react'
import { useWorkspace } from './store/workspace'
import { useSettings } from './store/settings'
import { Welcome } from './ui/Welcome'
import { Spine, StatusBar, Toolbar, TopBar } from './ui/Spine'
import { BoardsPane } from './ui/BoardsPane'
import { CanvasPane } from './ui/CanvasPane'
import { goPage, isPage, usePage, usePaneShown } from './ui/pages'
import { sidePanels, useSidePanel } from './ui/sidePanels'
import { Notices } from './ui/Notices'
import { DialogHost } from './ui/dialogs'
import { WelcomeTourDialog, WhatsNewDialog } from './ui/WhatsNew'
import type { StartNotes } from '@shared/changelog'
import { Palette, usePalette } from './features/palette/Palette'
import { SettingsDialog, useSettingsDialog } from './features/settings/SettingsDialog'
import { TasksView } from './features/tasks/TasksView'
import { QuickAddTask, useQuickAddTask } from './features/tasks/QuickAddTask'
import { TemplatesView } from './features/templates/TemplatesView'
import { RoadmapView } from './features/roadmap'
import { DistributionView } from './features/distribution/DistributionView'
import type { View } from './store/workspace'

/** The window title for views that aren't a board. */
const VIEW_TITLES: Partial<Record<View, string>> = { tasks: 'Tasks', templates: 'Templates', roadmap: 'Roadmap', distribution: 'Distribution' }
import { PdfDialog } from './features/export/PdfDialog'
import { Presenter } from './features/present/Present'
import { importPackageFile } from './features/templates/packages'
import { useReminderSync } from './features/tasks/useReminderSync'
import { BrowserPanel } from './features/browser/BrowserPanel'
import { SidePanelHost } from './ui/sidePanels'
import { ErrorBoundary } from './ui/ErrorBoundary'
import { ShortcutsSheet, useShortcuts } from './features/help/Shortcuts'
import { isTypingTarget } from './canvas/shortcuts'
import { notify } from './store/notices'

function useGlobalKeys(): void {
  useEffect(() => {
    const k = (e: KeyboardEvent): void => {
      const mod = e.ctrlKey || e.metaKey
      const key = e.key.toLowerCase()
      const s = useWorkspace.getState()
      if (!s.root) return
      if (mod && key === 'k') {
        e.preventDefault()
        usePalette.getState().show()
      } else if (mod && e.shiftKey && key === 'a') {
        e.preventDefault()
        useQuickAddTask.getState().show()
      } else if (mod && key === 'f' && !e.shiftKey && s.view === 'board') {
        e.preventDefault()
        const el = document.getElementById('pb-board-filter') as HTMLInputElement | null
        el?.focus()
        el?.select()
      } else if (mod && key === 's') {
        e.preventDefault()
        void s.flushSaves().then((r) =>
          r.ok ? notify('ok', 'Everything is saved.') : notify('error', `Not saved: ${r.unsaved.join(', ') || 'workspace'}. ${r.error ?? ''} RoadWorks keeps retrying.`)
        )
      } else if (e.key === '?' && !isTypingTarget(e.target)) {
        e.preventDefault()
        useShortcuts.getState().show()
      } else if (mod && key === ',') {
        e.preventDefault()
        useSettingsDialog.getState().show()
      } else if (e.altKey && e.key === 'ArrowLeft' && !isTypingTarget(e.target)) {
        e.preventDefault()
        s.back()
      } else if (e.altKey && e.key === 'ArrowRight' && !isTypingTarget(e.target)) {
        e.preventDefault()
        s.forward()
      }
    }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [])
}

/** Boards: the board tree, the canvas, then the docked panel (library, comments, agent or version history). */
function BoardsPage(): JSX.Element {
  const tree = usePaneShown('boards', 'tree')
  const canvas = usePaneShown('boards', 'canvas')
  return (
    <>
      {tree && <BoardsPane />}
      <CanvasPane hidden={!canvas} />
      <SidePanelHost />
    </>
  )
}

/** Overview and Roadmap: the roadmap view as it is, filling the page (one element, so switching keeps its state). */
function RoadmapPage(): JSX.Element {
  const page = usePage()
  return (
    <section className="pane grow pb-roadmap-pane" data-pane={page} aria-label={page === 'overview' ? 'Overview' : 'Roadmap'}>
      <RoadmapView />
    </section>
  )
}

/** Remembers the page and the docked panel for next time (settings.json), as Studio and Scribe do. */
function useRememberLayout(): void {
  const page = usePage()
  useEffect(() => {
    if (useSettings.getState().settings.page !== page) void useSettings.getState().set({ page })
  }, [page])
  useEffect(
    () =>
      useSidePanel.subscribe((s, prev) => {
        if (s.open !== prev.open) void useSettings.getState().set({ sidePanel: s.open })
      }),
    []
  )
}

/** Puts back the page and docked panel saved last time; runs once the workspace is open, before the shell shows. */
function restoreLayout(): void {
  const s = useSettings.getState().settings
  if (s.sidePanel && sidePanels().some((d) => d.id === s.sidePanel)) useSidePanel.getState().show(s.sidePanel)
  if (isPage(s.page) && useWorkspace.getState().root) goPage(s.page)
}

function Shell(): JSX.Element {
  const view = useWorkspace((s) => s.view)
  const page = usePage()
  const boardTitle = useWorkspace((s) => (s.currentBoardId ? s.boards[s.currentBoardId]?.title : ''))
  const wsName = useWorkspace((s) => s.meta?.name)
  useGlobalKeys()
  useReminderSync()
  useRememberLayout()
  useEffect(() => {
    const t = page === 'overview' ? 'Overview' : (VIEW_TITLES[view] ?? boardTitle)
    const title = `${t ? t + ' - ' : ''}${wsName ?? ''} - RoadWorks`
    document.title = title
    window.pb.app.setTitle(title)
  }, [view, page, boardTitle, wsName])
  return (
    <div className="pb-app" id="app">
      <Spine />
      <TopBar />
      <Toolbar />
      <main id="page-root">
        <div className="page" data-page={page}>
          {/* A display error on one page keeps the bars, so another page tab still works (it clears the error). */}
          <ErrorBoundary
            resetKey={page}
            fallback={(err, reset) => (
              <section className="pane grow pb-empty pb-canvas-error" data-pane="error">
                <p>This page hit a display error: {err.message}</p>
                <p>Your work is saved. Try again, or pick another page in the top bar. If it keeps happening, report it with a screenshot of this message.</p>
                <button className="pb-btn primary" onClick={reset}>Try again</button>
              </section>
            )}
          >
            {page === 'boards' && <BoardsPage />}
            {(page === 'overview' || page === 'roadmap') && <RoadmapPage />}
            {page === 'tasks' && <TasksView />}
            {page === 'templates' && <TemplatesView />}
            {page === 'distribution' && <DistributionView />}
          </ErrorBoundary>
          <BrowserPanel />
        </div>
      </main>
      <StatusBar />
      <Presenter />
      <Palette />
      <SettingsDialog />
      <QuickAddTask />
      <PdfDialog />
      <ShortcutsSheet />
    </div>
  )
}

export function App(): JSX.Element {
  const root = useWorkspace((s) => s.root)
  const loaded = useSettings((s) => s.loaded)
  const [bootError, setBootError] = useState<string | null>(null)
  const [booting, setBooting] = useState(true)
  const [notes, setNotes] = useState<StartNotes | null>(null)
  const closeNotes = useCallback(() => setNotes(null), [])

  useEffect(() => {
    void (async () => {
      try {
        await useSettings.getState().load()
        const last = useSettings.getState().settings.lastWorkspace
        if (last) {
          try {
            await useWorkspace.getState().openWorkspace(last)
            restoreLayout()
          } catch (e) {
            setBootError(`Could not open the last workspace (${last}): ${String((e as Error).message).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')}`)
          }
        }
      } finally {
        // AI tool calls that arrived while RoadWorks was starting (main holds them) now see the opened workspace.
        window.pb.agent?.ready()
      }
      setBooting(false)
      // The first open: the welcome tour. The first start on a new version: its changelog, once.
      setNotes(await window.pb.app.whatsNew().catch(() => null))
    })()
    const offFlush = window.pb.app.onFlushRequest(() => useWorkspace.getState().flushSaves())
    const offCmd = window.pb.app.onCommand((cmd, arg) => {
      if (cmd === 'quickAddTask') useQuickAddTask.getState().show()
      if (cmd === 'openPackage' && arg) {
        if (useWorkspace.getState().root) void importPackageFile(arg, { asTemplate: false })
        else notify('warn', 'Open a workspace first, then open the package again.')
      }
    })
    const offOpen = window.pb.pkg.onOpenFile((p) => {
      if (useWorkspace.getState().root) void importPackageFile(p, { asTemplate: false })
    })
    return () => {
      offFlush()
      offCmd()
      offOpen()
    }
  }, [])

  if (!loaded || booting) return <div className="pb-boot" />
  return (
    <ReactFlowProvider>
      {root ? <Shell /> : <Welcome error={bootError} />}
      <Notices />
      <DialogHost />
      {notes?.kind === 'news' && <WhatsNewDialog news={notes} onClose={closeNotes} />}
      {/* Above every other dialog: nothing else is asked until the tour is done. */}
      {notes?.kind === 'welcome' && <WelcomeTourDialog tour={notes} onClose={closeNotes} />}
    </ReactFlowProvider>
  )
}
