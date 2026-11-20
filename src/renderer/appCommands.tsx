import { registerCommands } from './features/palette/commands'
import { useWorkspace } from './store/workspace'
import { useSettings } from './store/settings'
import { allNodeDefs } from './nodes/registry'
import { addBoardPortal, addNodeOfType, fitAll, fitSelection, selectAll } from './canvas/actions'
import { createWorkspaceFlow, openWorkspaceFlow } from './ui/Welcome'
import { useSettingsDialog } from './features/settings/SettingsDialog'
import { HistoryPanel } from './features/history/HistoryPanel'
import { registerSidePanel, useSidePanel } from './ui/sidePanels'
import { usePresent } from './features/present/Present'
import { useQuickAddTask } from './features/tasks/QuickAddTask'
import { exportMarkdown, exportPng } from './features/export/exporters'
import { usePdfDialog } from './features/export/PdfDialog'
import { exportBoardPackage, importPackageFile, saveBoardAsTemplate } from './features/templates/packages'
import { placeFiles } from './canvas/drop'
import { useBrowserPanel } from './features/browser/BrowserPanel'
import { useShortcuts } from './features/help/Shortcuts'
import { cleanUnusedAssets } from './features/help/cleanup'
import { promptText } from './ui/dialogs'
import { BUILTIN_THEMES } from './features/theme/themes'
import { notify } from './store/notices'
import { CheckSquare, FolderOpen, FolderPlus, Settings, Palette, History, Presentation, Image, FileDown, FileText, Package, LayoutTemplate, Maximize, LayoutGrid, Plus, Upload, Pen, MousePointer2, Globe, Keyboard, Megaphone } from 'lucide-react'
import { registerArrange } from './features/arrange/commands'
import { ArrangePopover } from './features/arrange/ArrangePopover'
import { registerCanvasLayer } from './canvas/layers'
import { registerThreads } from './features/threads'
import { registerDraw } from './features/draw'
import { registerLibrary } from './features/library'
import { registerAgents } from './features/agent'
import { PACKAGE_FILTER } from '@shared/packageFile'
import { SELF_APP_ID, WORKS_APPS } from '@shared/works'

const onBoard = (): boolean => useWorkspace.getState().view === 'board' && !!useWorkspace.getState().currentBoardId

export async function insertFilesFromDialog(): Promise<void> {
  const paths = await window.pb.app.pickFiles([], true)
  if (!paths.length) return
  try {
    const assets = await window.pb.asset.importPaths(paths)
    const { nodeForDropped } = await import('./canvas/drop')
    const { addNodesAt } = await import('./canvas/actions')
    const nodes = assets.map((a) => nodeForDropped({ name: a.name, mime: a.mime, asset: a })).filter(Boolean)
    addNodesAt(nodes as never)
  } catch (e) {
    notify('error', `Could not add the files: ${(e as Error).message}`)
  }
}

export function registerAppCommands(): void {
  registerArrange()
  registerThreads()
  registerDraw()
  registerLibrary()
  registerAgents()
  registerSidePanel({ id: 'history', title: 'History', icon: History, order: 40, Component: HistoryPanel })
  registerCanvasLayer({ id: 'arrange-popover', order: 90, space: 'screen', Component: ArrangePopover })
  registerCommands([
    { id: 'tasks.open', title: 'Open Tasks', section: 'Tasks', icon: <CheckSquare size={15} />, run: () => useWorkspace.getState().setView('tasks') },
    { id: 'distribution.open', title: 'Open Distribution (release kits)', section: 'Roadmap', icon: <Megaphone size={15} />, run: () => useWorkspace.getState().setView('distribution') },
    { id: 'tasks.quickAdd', title: 'Quick add task', section: 'Tasks', keys: 'Ctrl+Shift+A', icon: <Plus size={15} />, run: () => useQuickAddTask.getState().show() },
    {
      id: 'board.new',
      title: 'New board inside this board',
      section: 'Boards',
      icon: <LayoutGrid size={15} />,
      when: onBoard,
      run: async () => {
        const v = await promptText('New board', { placeholder: 'Board name', okLabel: 'Create' })
        if (v?.trim()) addBoardPortal(v.trim())
      }
    },
    { id: 'browser.panel', title: 'Open the side browser', section: 'Web', icon: <Globe size={15} />, keywords: 'web internet search wiki', run: () => (useBrowserPanel.getState().open ? useBrowserPanel.getState().hide() : useBrowserPanel.getState().show()) },
    { id: 'board.present', title: 'Present frames', section: 'Board', icon: <Presentation size={15} />, when: onBoard, run: () => usePresent.getState().start() },
    { id: 'board.history', title: 'Version history', section: 'Board', icon: <History size={15} />, when: onBoard, run: () => useSidePanel.getState().show('history') },
    { id: 'view.fit', title: 'Fit everything', section: 'View', keys: '1', icon: <Maximize size={15} />, when: onBoard, run: fitAll },
    { id: 'view.fitSel', title: 'Fit selection', section: 'View', keys: '2', when: onBoard, run: fitSelection },
    { id: 'edit.selectAll', title: 'Select all', section: 'Edit', keys: 'Ctrl+A', when: onBoard, run: selectAll },
    { id: 'edit.undo', title: 'Undo', section: 'Edit', keys: 'Ctrl+Z', when: onBoard, run: () => useWorkspace.getState().undo() },
    { id: 'edit.redo', title: 'Redo', section: 'Edit', keys: 'Ctrl+Y', when: onBoard, run: () => useWorkspace.getState().redo() },
    { id: 'tool.select', title: 'Select tool', section: 'Tools', keys: 'V', icon: <MousePointer2 size={15} />, when: onBoard, run: () => useWorkspace.getState().setTool('select') },
    { id: 'tool.pen', title: 'Pen', section: 'Tools', keys: 'P', icon: <Pen size={15} />, when: onBoard, run: () => useWorkspace.getState().setTool('pen') },
    { id: 'tool.highlighter', title: 'Highlighter', section: 'Tools', keys: 'H', when: onBoard, run: () => useWorkspace.getState().setTool('highlighter') },
    { id: 'tool.eraser', title: 'Eraser', section: 'Tools', keys: 'E', when: onBoard, run: () => useWorkspace.getState().setTool('eraser') },
    { id: 'view.snap', title: 'Toggle snap to grid', section: 'View', keys: 'G', run: () => void useSettings.getState().set({ gridSnap: !useSettings.getState().settings.gridSnap }) },
    { id: 'view.minimap', title: 'Toggle minimap', section: 'View', run: () => void useSettings.getState().set({ showMinimap: !useSettings.getState().settings.showMinimap }) },
    { id: 'view.drawings', title: 'Show or hide drawings', section: 'View', run: () => void useSettings.getState().set({ drawingLayerVisible: !useSettings.getState().settings.drawingLayerVisible }) },
    { id: 'insert.files', title: 'Add images or files…', section: 'Add', icon: <Upload size={15} />, when: onBoard, run: () => void insertFilesFromDialog() },
    { id: 'export.png', title: 'Export board as image', section: 'Export', icon: <Image size={15} />, when: onBoard, run: () => void exportPng('board') },
    { id: 'export.pdf', title: 'Export PDF…', section: 'Export', icon: <FileDown size={15} />, when: onBoard, run: () => usePdfDialog.getState().show() },
    { id: 'export.md', title: 'Export Markdown', section: 'Export', icon: <FileText size={15} />, when: onBoard, run: () => void exportMarkdown() },
    { id: 'export.package', title: 'Export board package…', section: 'Export', icon: <Package size={15} />, when: onBoard, run: () => void exportBoardPackage() },
    { id: 'template.save', title: 'Save board as template…', section: 'Templates', icon: <LayoutTemplate size={15} />, when: onBoard, run: () => void saveBoardAsTemplate() },
    { id: 'template.open', title: 'Browse templates', section: 'Templates', icon: <LayoutTemplate size={15} />, run: () => useWorkspace.getState().setView('templates') },
    {
      id: 'package.import',
      title: 'Import a board package…',
      section: 'Templates',
      run: async () => {
        const [p] = await window.pb.app.pickFiles([PACKAGE_FILTER], false)
        if (p) await importPackageFile(p, { asTemplate: false })
      }
    },
    { id: 'workspace.open', title: 'Open another workspace…', section: 'Workspace', icon: <FolderOpen size={15} />, run: () => void openWorkspaceFlow().catch((e) => notify('error', String(e.message))) },
    { id: 'workspace.new', title: 'New workspace…', section: 'Workspace', icon: <FolderPlus size={15} />, run: () => void createWorkspaceFlow().catch((e) => notify('error', String(e.message))) },
    { id: 'workspace.reveal', title: 'Show workspace folder', section: 'Workspace', run: () => void window.pb.workspace.reveal() },
    { id: 'help.shortcuts', title: 'Keyboard shortcuts', section: 'Help', keys: '?', icon: <Keyboard size={15} />, run: () => useShortcuts.getState().show() },
    { id: 'workspace.cleanup', title: 'Clean up unused files', section: 'Workspace', keywords: 'assets disk space delete', run: () => void cleanUnusedAssets() },
    { id: 'app.devtools', title: 'Toggle developer tools', section: 'Help', run: () => window.pb.app.toggleDevTools() },
    { id: 'app.settings', title: 'Settings', section: 'App', icon: <Settings size={15} />, run: () => useSettingsDialog.getState().show('general') },
    { id: 'app.theme', title: 'Theme editor', section: 'App', icon: <Palette size={15} />, run: () => useSettingsDialog.getState().show('theme') },
    ...WORKS_APPS.filter((a) => a.id !== SELF_APP_ID).map((a) => ({
      id: 'works.open.' + a.id,
      title: 'Open ' + a.name,
      section: 'Works apps',
      keywords: 'switch app works',
      run: () => void window.pb.works.openApp(a.id).then((text) => text && notify('info', text))
    })),
    ...BUILTIN_THEMES.map((t) => ({ id: 'theme.' + t.id, title: `Theme: ${t.name}`, section: 'App', keywords: 'color dark light', run: () => void useSettings.getState().set({ themeId: t.id }) }))
  ])
  for (const d of allNodeDefs()) {
    if (d.hidden) continue
    registerCommands([{ id: 'add.' + d.type, title: `Add ${d.label.toLowerCase()}`, section: 'Add', icon: <d.icon size={15} />, keywords: d.description, when: onBoard, run: () => void addNodeOfType(d.type) }])
  }
  void placeFiles
}
