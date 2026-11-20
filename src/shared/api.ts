import type { Board, WorkspaceMeta } from './model'
import type { Kind as RoadmapKind, Op as RoadmapOp, RoadmapDoc } from './roadmap/model'
import type { AiAppsStatus } from './launcher'
import type { GithubActivity, GithubState } from './github'
import type { Kit } from './distribution'
import type { ChangelogSection, StartNotes } from './changelog'

/** The window.pb contract between the sandboxed renderer and main. */

export interface FileFilter {
  name: string
  extensions: string[]
}

export interface AssetInfo {
  /** sha256 hex of the content. */
  id: string
  /** Lower-case extension without the dot ('' if none). */
  ext: string
  size: number
  mime: string
  /** Original file name, for display. */
  name: string
}

export interface SnapshotInfo {
  boardId: string
  file: string
  time: string
  size: number
}

export interface RecoveredBoard {
  boardId: string
  from: 'snapshot' | 'empty'
  movedTo: string
}

export interface OpenResult {
  root: string
  meta: WorkspaceMeta
  boards: Board[]
  recovered: RecoveredBoard[]
  /** Board files that could not be read (locked/offline); left untouched on disk. */
  unreadable?: { boardId: string; error: string }[]
}

export interface LinkPreview {
  url: string
  title?: string
  description?: string
  image?: string
  favicon?: string
  siteName?: string
}

export type AgentRunEvent =
  | { runId: string; kind: 'start'; runner: string }
  | { runId: string; kind: 'text'; text: string }
  | { runId: string; kind: 'tool'; tool: string; ok?: boolean; detail?: string }
  | { runId: string; kind: 'error'; text: string }
  | { runId: string; kind: 'done'; ok: boolean; text?: string }

export interface AgentActivity {
  at: string
  client: string
  runId?: string
  tool: string
  ok: boolean
  detail: string
}

export interface VideoMeta {
  title?: string
  channel?: string
  thumb: AssetInfo | null
}

export interface ThemeDef {
  id: string
  name: string
  dark: boolean
  tokens: Record<string, string>
}

export interface AppSettings {
  recent: string[]
  lastWorkspace: string | null
  themeId: string
  customThemes: ThemeDef[]
  closeToTray: boolean
  startWithWindows: boolean
  exportScale: number
  gridSnap: boolean
  showMinimap: boolean
  drawingLayerVisible: boolean
  windowBounds?: { x: number; y: number; width: number; height: number; maximized: boolean } | null
  /** Who you are in comments and on shared boards. Main fills clientId on first run. */
  profile: Profile
  /** Agents (Claude Code, Codex, endpoints) may change boards through the built-in MCP server. */
  agentsCanEdit: boolean
  /** The Agent panel's runner and its settings (endpoint keys are stored encrypted, not here). */
  agent: AgentSettings
  /** Folders the user chose for roadmap plan-board copies; RoadWorks writes plan boards only into these. */
  roadmapFolders: string[]
  /** The version whose What's new this profile has seen. Null until the first open's welcome tour is finished or skipped. */
  lastSeenVersion: string | null
  /** The page tab last shown (overview, boards, roadmap, tasks, messages, templates, distribution). */
  page: string
  /** Panes hidden with the toolbar's Panels buttons, per page. */
  hiddenPanes: Record<string, string[]>
  /** The docked panel open beside the canvas (library, threads, agent, history), if any. */
  sidePanel: string | null
}

/** Shown once when RoadWorks first opens on a new version: its changelog section(s). */
export interface WhatsNew {
  version: string
  sections: ChangelogSection[]
}

export type AgentRunnerKind = 'claude' | 'codex' | 'endpoint' | 'custom'

export interface AgentSettings {
  runner: AgentRunnerKind
  /** OpenAI-compatible (/chat/completions) or Anthropic Messages endpoint. */
  endpoint: { api: 'openai' | 'anthropic'; baseUrl: string; model: string; name: string }
  /** A command line; {prompt} and {mcp_config} are replaced. */
  customCommand: string
}

export interface Profile {
  /** Stable per install; identifies this copy of RoadWorks in shared folders and presence. */
  clientId: string
  name: string
  color: string
}

/** Colors offered for presence and comments. */
export const PROFILE_COLORS = ['#f2c14e', '#4ea3f2', '#6fcf6f', '#f27e4e', '#c58af2', '#4ed6c8', '#f26d8f', '#b8c45a']

export const DEFAULT_SETTINGS: AppSettings = {
  recent: [],
  lastWorkspace: null,
  themeId: 'light',
  customThemes: [],
  closeToTray: false,
  startWithWindows: false,
  exportScale: 2,
  gridSnap: false,
  showMinimap: true,
  drawingLayerVisible: true,
  profile: { clientId: '', name: '', color: PROFILE_COLORS[0] },
  agentsCanEdit: true,
  agent: {
    runner: 'claude',
    endpoint: { api: 'openai', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat', name: 'Endpoint' },
    customCommand: ''
  },
  roadmapFolders: [],
  lastSeenVersion: null,
  page: 'boards',
  hiddenPanes: {},
  sidePanel: null
}

export interface FlushResult {
  ok: boolean
  error: string | null
  unsaved: string[]
}

export interface ReminderItem {
  taskId: string
  boardId: string
  nodeId: string
  title: string
  body: string
  /** ISO datetime. */
  at: string
}

export interface PackageInfo {
  title: string
  boardCount: number
  assetCount: number
  createdAt: string
}

/** Where a user library lives: per install (`mine`) or per workspace. */
export type LibraryTarget = 'mine' | 'workspace'

export interface LibraryItem {
  id: string
  name: string
  kind: 'svg' | 'raster'
  /** Content-addressed file name, `<sha256>.<ext>`. */
  file: string
  tags: string[]
  collection: string
  w: number
  h: number
  pixel: boolean
  colorizable: boolean
  uses: number
  createdAt: string
  /** Original path or 'saved'. */
  source: string
}

export interface LibraryPatch {
  name?: string
  tags?: string[]
  collection?: string
}

export interface LibrarySetInfo {
  id: string
  name: string
  total: number
  license: { title: string; spdx: string }
  author: { name: string; url: string }
}

export interface LibraryIconHit {
  set: string
  name: string
}

export interface TemplateInfo {
  id: string
  title: string
  description: string
  /** Gallery group ('' = none). */
  category: string
  builtin: boolean
  /** Absolute path of the .planboard file. */
  path: string
}

export interface ImportedPackage {
  rootBoardId: string
  boards: Board[]
}

export type MenuCommand = string

export interface PbApi {
  platform: string
  /** The Spine's app switcher: open another Works app (answers a toast text when it can't, else null), and which apps could be opened from here. */
  works: {
    openApp(id: string): Promise<string | null>
    apps(): Promise<Record<string, boolean>>
  }
  app: {
    getSettings(): Promise<AppSettings>
    setSettings(patch: Partial<AppSettings>): Promise<AppSettings>
    /** inDataFolder: the dialog starts in BaseWorks' RoadWorks folder when there is one. */
    pickFolder(title: string, inDataFolder?: boolean): Promise<string | null>
    /** BaseWorks' RoadWorks folder (DataFolder in RoadWorks.settings.json); null without BaseWorks. */
    dataFolder(): Promise<string | null>
    pickFiles(filters?: FileFilter[], multi?: boolean): Promise<string[]>
    saveDialog(defaultName: string, filters: FileFilter[]): Promise<string | null>
    openExternal(url: string): Promise<void>
    showItemInFolder(path: string): Promise<void>
    version(): Promise<string>
    /**
     * What to show on opening: the welcome tour when no version is recorded (recorded when it's finished or skipped),
     * What's new once after an update (marked seen when handed out), or null.
     */
    whatsNew(): Promise<StartNotes | null>
    onCommand(cb: (cmd: MenuCommand, arg?: string) => void): () => void
    /** Main asks the renderer to save everything before quitting. */
    onFlushRequest(cb: () => Promise<FlushResult>): () => void
    setTitle(title: string): void
    toggleDevTools(): void
    notify(title: string, body: string): Promise<void>
    pathForFile(file: File): string
    capturePage(rect: { x: number; y: number; width: number; height: number }): Promise<Uint8Array>
  }
  workspace: {
    create(root: string, name: string): Promise<OpenResult>
    /** Creates a workspace in a new folder named after it inside BaseWorks' RoadWorks folder (main picks the path). */
    createInDataFolder(name: string): Promise<OpenResult>
    open(root: string): Promise<OpenResult>
    saveMeta(meta: WorkspaceMeta): Promise<void>
    reveal(): Promise<void>
  }
  board: {
    save(board: Board): Promise<void>
    deleteFile(id: string): Promise<void>
  }
  snapshot: {
    list(boardId: string): Promise<SnapshotInfo[]>
    read(boardId: string, file: string): Promise<Board>
    take(board: Board): Promise<void>
  }
  asset: {
    /** Imports paths picked in a file dialog this session. */
    importPaths(paths: string[]): Promise<AssetInfo[]>
    /** Imports dropped/pasted files that exist on disk; null entries had no path (use importBytes). */
    importFiles(files: File[]): Promise<(AssetInfo | null)[]>
    importBytes(bytes: Uint8Array, name: string): Promise<AssetInfo>
    url(id: string, ext: string): string
    reveal(id: string): Promise<void>
    openWith(id: string): Promise<void>
    unused(referenced: string[]): Promise<string[]>
    trash(ids: string[]): Promise<void>
    exportTo(id: string, ext: string, defaultName: string): Promise<boolean>
  }
  library: {
    sets(): Promise<LibrarySetInfo[]>
    search(q: string, opts?: { set?: string; limit?: number }): Promise<LibraryIconHit[]>
    iconSvg(set: string, name: string, color?: string): Promise<string | null>
    list(target: LibraryTarget): Promise<LibraryItem[]>
    importPaths(paths: string[], target: LibraryTarget): Promise<LibraryItem[]>
    importBytes(name: string, bytes: Uint8Array, target: LibraryTarget, collection?: string): Promise<LibraryItem>
    update(target: LibraryTarget, id: string, patch: LibraryPatch): Promise<void>
    remove(target: LibraryTarget, id: string): Promise<void>
    bump(target: LibraryTarget, id: string): Promise<void>
  }
  link: {
    preview(url: string): Promise<LinkPreview>
  }
  file: {
    /** Only paths returned by saveDialog/pickFiles in this session are allowed. */
    writeBytes(path: string, bytes: Uint8Array): Promise<void>
    writeText(path: string, text: string): Promise<void>
    readBytes(path: string): Promise<Uint8Array>
    readText(path: string): Promise<string>
  }
  pkg: {
    exportBoard(boardId: string, path: string, boards: Board[], title: string): Promise<void>
    import(path: string): Promise<ImportedPackage>
    listTemplates(): Promise<TemplateInfo[]>
    saveTemplate(boardId: string, boards: Board[], title: string, description: string, category?: string): Promise<void>
    /** A template's picture as a data URL (its own, or rendered and cached); null for an empty board. */
    templateThumb(path: string): Promise<string | null>
    /** A board's picture as a data URL, for previews. */
    boardThumb(boardId: string, boards: Board[]): Promise<string | null>
    onOpenFile(cb: (path: string) => void): () => void
  }
  reminders: {
    schedule(items: ReminderItem[]): Promise<void>
    onFire(cb: (item: ReminderItem) => void): () => void
  }
  browser: {
    openPanel(url: string, bounds: { x: number; y: number; width: number; height: number }): Promise<void>
    setPanelBounds(bounds: { x: number; y: number; width: number; height: number } | null): Promise<void>
    panelNavigate(action: 'back' | 'forward' | 'reload' | 'go', url?: string): Promise<void>
    closePanel(): Promise<void>
    capturePanel(): Promise<Uint8Array>
    onPanelState(cb: (s: { url: string; title: string; canBack: boolean; canForward: boolean; loading: boolean }) => void): () => void
  }
  video: {
    /** Title, channel and a thumbnail imported into the workspace for a video URL. Never throws on network errors. */
    meta(url: string): Promise<VideoMeta>
  }
  /** The built-in MCP server's tool calls arrive here; the renderer owns the boards. */
  agent: {
    endpoint(): Promise<{ port: number; url: string } | null>
    /** The AI apps BaseWorks connected to RoadWorks, as it last saw them (read from its settings file each time). */
    aiApps(): Promise<AiAppsStatus>
    /** Opens BaseWorks on its AI APPS page; rejects when it can't. */
    openSuite(): Promise<void>
    snippets(): Promise<{ json: string; toml: string; http: string }>
    run(req: { runId: string; runner: AgentRunnerKind; prompt: string; settings: AgentSettings }): Promise<void>
    stop(runId: string): Promise<void>
    runners(): Promise<Record<string, boolean>>
    setEndpointKey(key: string | null): Promise<void>
    hasEndpointKey(): Promise<boolean>
    onRun(cb: (e: AgentRunEvent) => void): () => void
    onCall(cb: (id: number, tool: string, args: Record<string, unknown>, meta: { client: string; runId?: string }) => void): () => void
    reply(id: number, result: unknown): void
    /** The page can take tool calls: its bridge is listening and the startup workspace is open (or failed to open). */
    ready(): void
    onActivity(cb: (a: AgentActivity) => void): () => void
  }
  /** Hidden render windows (agents' render tool). */
  render: {
    /** `linked`: the boards `board` links to (and their children), for its board links; `archived`: archived board ids. */
    onBoard(cb: (p: { board: Board; linked?: Board[]; archived?: string[]; viewport: { x: number; y: number; zoom: number }; size: { width: number; height: number } }) => void): () => void
    ready(): void
  }
  threads: {
    getRead(): Promise<Record<string, string>>
    setRead(threadId: string, iso: string): Promise<void>
  }
  /** The workspace roadmap (roadmap.json): folders, projects, phases and cards. */
  roadmap: {
    get(): Promise<RoadmapState | null>
    apply(op: RoadmapOp, kind: RoadmapKind, id: string | null, data: Record<string, unknown> | null): Promise<string | null>
    /** Saves the whole roadmap (no project) or one project as a .roadmap.json; answers the path, or null when cancelled. */
    exportFile(projectId?: string | null): Promise<string | null>
    /** Saves the roadmap as Markdown for reading; answers the path, or null when cancelled. */
    exportMarkdown(): Promise<string | null>
    /** Merges a .roadmap.json into this roadmap (nothing is overwritten); null when cancelled. */
    importExport(): Promise<{ added: { folders: number; projects: number; phases: number; cards: number }; projects: string[] } | null>
    /** Replaces the roadmap with a file chosen in a dialog. False when cancelled. */
    importFile(): Promise<boolean>
    /** Folder dialog; the chosen folder receives a copy of the project's plan boards. */
    chooseFolder(projectId: string): Promise<string | null>
    clearFolder(projectId: string): Promise<void>
    revealFolder(projectId: string): Promise<void>
    savePlanBoards(projectId: string, boards: Board[]): Promise<{ written: number; folder: string | null }>
    onChange(cb: (s: RoadmapState) => void): () => void
  }
  /** Distribution kits (distribution/<project>.json in the workspace) and their Discord webhooks. */
  dist: {
    get(project: string): Promise<Kit>
    /** Changes whole sections or single fields; answers the kit as saved. */
    change(project: string, patch: Record<string, unknown>): Promise<Kit>
    hasWebhook(project: string): Promise<boolean>
    setWebhook(project: string, url: string | null): Promise<void>
    /** Posts to the project's Discord webhook with the given pictures attached. Only from the Post button. */
    postDiscord(project: string, payload: Record<string, unknown>, files: { name: string; bytes: Uint8Array }[]): Promise<{ ok: true; id: string }>
    onChanged(cb: (kit: Kit) => void): () => void
  }
  github: {
    state(): Promise<GithubState>
    /** Starts "Sign in with GitHub": opens github.com/login/device; the state carries the code to enter. */
    signIn(): Promise<GithubState>
    cancel(): Promise<GithubState>
    signOut(): Promise<GithubState>
    /** What happened in one of this workspace's projects' repo (or its clone) since a date. */
    activity(target: { project: string }, since?: string): Promise<GithubActivity>
    onState(cb: (s: GithubState) => void): () => void
  }
}

export interface RoadmapState {
  doc: RoadmapDoc
  error: string | null
}
