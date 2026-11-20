import type { BrowserWindow } from 'electron'
import type { WorkspaceStore } from './workspace/workspaceStore'
import type { RoadmapStore } from './roadmap/roadmapStore'

/** Process-wide main state shared by the IPC handlers. */
export const state: {
  win: BrowserWindow | null
  store: WorkspaceStore | null
  /** The open workspace's roadmap.json. */
  roadmap: RoadmapStore | null
  /** Paths the user picked in a dialog this session; file.* may only touch these. */
  allowedPaths: Set<string>
  quitting: boolean
  keepInTray: boolean
  pendingOpenFiles: string[]
  /** .roadworks and .planboard files the OS asked us to open (double-click); importable without a dialog. */
  openedFiles: Set<string>
} = {
  win: null,
  store: null,
  roadmap: null,
  allowedPaths: new Set(),
  quitting: false,
  keepInTray: false,
  pendingOpenFiles: [],
  openedFiles: new Set()
}

export function allowPath(p: string): void {
  state.allowedPaths.add(process.platform === 'win32' ? p.toLowerCase() : p)
}

export function isAllowedPath(p: string): boolean {
  return state.allowedPaths.has(process.platform === 'win32' ? p.toLowerCase() : p)
}
