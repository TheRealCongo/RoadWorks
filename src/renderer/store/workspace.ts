import { create } from 'zustand'
import { applyPatches, enablePatches, produceWithPatches, setAutoFreeze } from 'immer'
import type { Board, LibraryRef, NodeRecord, Stroke, WorkspaceMeta } from '@shared/model'
import { createBoard, nowIso } from '@shared/model'
import type { OpenResult } from '@shared/api'
import { History } from './history'
import { notify } from './notices'
import { clearPendingKeys } from '../canvas/pendingKeys'

enablePatches()
setAutoFreeze(true)

export type Tool =
  | 'select' | 'pen' | 'highlighter' | 'line' | 'arrow' | 'rect' | 'ellipse' | 'eraser'
  | 'diamond' | 'triangle' | 'star' | 'hexagon' | 'polygon' | 'callout' | 'text' | 'stamp' | 'lasso' | 'comment'
export type View = 'board' | 'tasks' | 'templates' | 'roadmap' | 'distribution'

export const AUTOSAVE_MS = 800

/** Who made a board change: the user, or an agent through the MCP. */
export type CommitOrigin = 'local' | 'agent'
export type CommitKind = 'edit' | 'silent' | 'undo' | 'redo' | 'create' | 'delete' | 'load'

/** One board mutation, as seen by commit listeners (agent activity, smart frames). next is null on delete. */
export interface BoardCommit {
  boardId: string
  prev: Board | null
  next: Board | null
  origin: CommitOrigin
  kind: CommitKind
}

export interface ChangeOptions {
  origin?: CommitOrigin
  /** Every change with this group id becomes one undo step (an agent run). */
  group?: string
}

const commitListeners = new Set<(c: BoardCommit) => void>()
/** Render windows hold a copy of a board: they must never write it back. */
let readOnly = false
export function setReadOnlyStore(on: boolean): void {
  readOnly = on
}

/** Subscribes to every board mutation. Returns the unsubscribe function. */
export function onBoardCommit(cb: (c: BoardCommit) => void): () => void {
  commitListeners.add(cb)
  return () => commitListeners.delete(cb)
}

function emit(c: BoardCommit): void {
  for (const cb of commitListeners) {
    try {
      cb(c)
    } catch (err) {
      console.error('board commit listener failed', err)
    }
  }
}
const RETRY_MS = [2000, 4000, 8000, 15000, 30000]

export interface WorkspaceState {
  root: string | null
  meta: WorkspaceMeta | null
  boards: Record<string, Board>
  currentBoardId: string | null
  view: View
  navBack: string[]
  navFwd: string[]
  dirty: Record<string, true>
  saving: boolean
  saveError: string | null
  /** When everything on screen was last known to be on disk (opened or saved), in ms. */
  savedAt: number | null
  selection: string[]
  editingNodeId: string | null
  focusNodeId: string | null
  tool: Tool
  penColor: string
  penSize: number
  /** Node to pan to and flash once the canvas mounts. */
  reveal: { boardId: string; nodeId: string; seq: number } | null
  searchFilter: string
  /** True while an export is capturing the canvas (forces full detail, hides chrome). */
  exporting: boolean
  /** True while the user drags nodes (smart frames wait for the drop). */
  dragging: boolean
  /** Selected drawing-layer strokes (separate from node selection). */
  strokeSelection: string[]
  /** Style for new strokes (and what the style bar edits). */
  penFill: string | null
  penDash: NonNullable<Stroke['dash']>
  penOpacity: number
  penFontSize: number
  penArrowStart: boolean
  eraserMode: 'stroke' | 'partial'
  /** The library item the stamp tool places. */
  stampRef: LibraryRef | null

  openWorkspace(root: string, create?: { name: string }): Promise<OpenResult>
  /** Installed by BaseWorks: a new workspace in a folder main makes inside BaseWorks' RoadWorks folder. */
  createInDataFolder(name: string): Promise<OpenResult>
  closeWorkspace(): Promise<void>
  loadResult(r: OpenResult): void
  change(boardId: string, fn: (b: Board) => void, mergeKey?: string, opts?: ChangeOptions): void
  /** Change without an undo entry (viewport, generated thumbnails, loaded metadata). */
  changeSilently(boardId: string, fn: (b: Board) => void): void
  undo(): void
  redo(): void
  sealHistory(): void
  setMeta(fn: (m: WorkspaceMeta) => void): void
  navigate(boardId: string, pushHistory?: boolean): void
  back(): void
  forward(): void
  setView(v: View): void
  createBoard(parentId: string | null, title: string): Board
  addBoards(boards: Board[]): void
  archiveBoard(boardId: string): void
  restoreBoard(boardId: string): void
  /** Moves a board in the tree: under a new parent, before a sibling (or last). */
  moveBoard(boardId: string, parentId: string, beforeId?: string): void
  deleteBoardForever(boardId: string): Promise<void>
  /** Saves everything now. Reports boards that still could not be written. */
  flushSaves(): Promise<{ ok: boolean; error: string | null; unsaved: string[] }>
  setSelection(ids: string[]): void
  setEditing(id: string | null): void
  setFocus(id: string | null): void
  setTool(t: Tool): void
  setPen(color?: string, size?: number): void
  revealNode(boardId: string, nodeId: string): void
  setSearchFilter(q: string): void
  setDragging(on: boolean): void
  setStrokeSelection(ids: string[]): void
  setDrawStyle(patch: Partial<Pick<WorkspaceState, 'penFill' | 'penDash' | 'penOpacity' | 'penFontSize' | 'penArrowStart' | 'eraserMode'>>): void
  setStampRef(ref: LibraryRef | null): void
}

export const history = new History(200)
const timers = new Map<string, ReturnType<typeof setTimeout>>()
const versions = new Map<string, number>()
let retryIdx = 0
let metaTimer: ReturnType<typeof setTimeout> | null = null
let revealSeq = 0

function bump(boardId: string): number {
  const v = (versions.get(boardId) ?? 0) + 1
  versions.set(boardId, v)
  return v
}

export const useWorkspace = create<WorkspaceState>((set, get) => {
  async function saveBoard(boardId: string): Promise<void> {
    timers.delete(boardId)
    const b = get().boards[boardId]
    if (!b) return
    const v = versions.get(boardId) ?? 0
    set({ saving: true })
    try {
      await window.pb.board.save({ ...b, updatedAt: nowIso() })
      retryIdx = 0
      if ((versions.get(boardId) ?? 0) === v) {
        const dirty = { ...get().dirty }
        delete dirty[boardId]
        set({ dirty })
      }
      set({ saveError: null, saving: Object.keys(get().dirty).length > 0 && timers.size > 0, savedAt: Date.now() })
    } catch (err) {
      const delay = RETRY_MS[Math.min(retryIdx++, RETRY_MS.length - 1)]
      set({ saveError: (err as Error).message || String(err), saving: false })
      timers.set(boardId, setTimeout(() => void saveBoard(boardId), delay))
    }
  }

  function scheduleSave(boardId: string): void {
    if (readOnly) return
    const old = timers.get(boardId)
    if (old) clearTimeout(old)
    timers.set(boardId, setTimeout(() => void saveBoard(boardId), AUTOSAVE_MS))
  }

  function scheduleMeta(): void {
    if (readOnly) return
    if (metaTimer) clearTimeout(metaTimer)
    metaTimer = setTimeout(async () => {
      metaTimer = null
      const m = get().meta
      if (m) {
        try {
          await window.pb.workspace.saveMeta(m)
        } catch (err) {
          set({ saveError: (err as Error).message })
          scheduleMeta()
        }
      }
    }, AUTOSAVE_MS)
  }

  function markDirty(boardId: string): void {
    bump(boardId)
    if (!get().dirty[boardId]) set({ dirty: { ...get().dirty, [boardId]: true } })
    scheduleSave(boardId)
  }

  /** The single funnel every board mutation passes through. */
  function commit(boardId: string, next: Board, kind: CommitKind, origin: CommitOrigin, extra?: Partial<WorkspaceState>): void {
    const prev = get().boards[boardId] ?? null
    set({ boards: { ...get().boards, [boardId]: next }, ...extra })
    markDirty(boardId)
    emit({ boardId, prev, next, origin, kind })
  }

  /** Shows a workspace main just opened or created, and says what it had to recover. */
  function opened(r: OpenResult): OpenResult {
    get().loadResult(r)
    for (const u of r.unreadable ?? []) {
      notify('warn', `A board file could not be read and was left untouched (${u.error}). Close other programs using the workspace folder, then reopen it.`)
    }
    for (const rec of r.recovered) {
      const title = r.boards.find((b) => b.id === rec.boardId)?.title ?? rec.boardId
      notify(
        'warn',
        rec.from === 'snapshot'
          ? `"${title}" was damaged on disk. It was restored from its latest snapshot; the damaged file was kept.`
          : `"${title}" was damaged on disk and had no snapshot, so it opened empty. The damaged file was kept.`,
        { label: 'Show file', run: () => void window.pb.app.showItemInFolder(rec.movedTo) }
      )
    }
    return r
  }

  return {
    root: null,
    meta: null,
    boards: {},
    currentBoardId: null,
    view: 'board',
    navBack: [],
    navFwd: [],
    dirty: {},
    saving: false,
    saveError: null,
    savedAt: null,
    selection: [],
    editingNodeId: null,
    focusNodeId: null,
    tool: 'select',
    penColor: '#f2c14e',
    penSize: 4,
    reveal: null,
    searchFilter: '',
    exporting: false,
    dragging: false,
    strokeSelection: [],
    penFill: null,
    penDash: 'solid',
    penOpacity: 1,
    penFontSize: 20,
    penArrowStart: false,
    eraserMode: 'stroke',
    stampRef: null,

    async openWorkspace(root, create) {
      await get().flushSaves()
      return opened(create ? await window.pb.workspace.create(root, create.name) : await window.pb.workspace.open(root))
    },

    async createInDataFolder(name) {
      await get().flushSaves()
      return opened(await window.pb.workspace.createInDataFolder(name))
    },

    loadResult(r) {
      const boards: Record<string, Board> = {}
      for (const b of r.boards) boards[b.id] = b
      history.clearAll()
      set({
        root: r.root,
        meta: r.meta,
        boards,
        currentBoardId: r.meta.rootBoardId,
        view: 'board',
        navBack: [],
        navFwd: [],
        dirty: {},
        saveError: null,
        savedAt: Date.now(),
        selection: [],
        editingNodeId: null,
        focusNodeId: null
      })
      for (const b of r.boards) emit({ boardId: b.id, prev: null, next: b, origin: 'local', kind: 'load' })
    },

    async closeWorkspace() {
      await get().flushSaves()
      set({ root: null, meta: null, boards: {}, currentBoardId: null })
    },

    change(boardId, fn, mergeKey, opts) {
      const b = get().boards[boardId]
      if (!b) return
      const [next, patches, inverse] = produceWithPatches(b, fn)
      if (patches.length === 0) return
      history.record(boardId, patches, inverse, mergeKey, Date.now(), opts?.group)
      commit(boardId, next, 'edit', opts?.origin ?? 'local')
    },

    changeSilently(boardId, fn) {
      const b = get().boards[boardId]
      if (!b) return
      const [next, patches] = produceWithPatches(b, fn)
      if (patches.length === 0) return
      commit(boardId, next, 'silent', 'local')
    },

    undo() {
      const id = get().currentBoardId
      if (!id) return
      const p = history.undo(id)
      if (!p) return
      const b = applyPatches(get().boards[id], p)
      const ids = new Set(b.nodes.map((n) => n.id))
      commit(id, b, 'undo', 'local', { selection: get().selection.filter((s) => ids.has(s)) })
    },

    redo() {
      const id = get().currentBoardId
      if (!id) return
      const p = history.redo(id)
      if (!p) return
      commit(id, applyPatches(get().boards[id], p), 'redo', 'local')
    },

    sealHistory() {
      const id = get().currentBoardId
      if (id) history.seal(id)
    },

    setMeta(fn) {
      const m = get().meta
      if (!m) return
      const [next] = produceWithPatches(m, fn)
      set({ meta: next })
      scheduleMeta()
    },

    navigate(boardId, pushHistory = true) {
      const cur = get().currentBoardId
      if (!get().boards[boardId]) return
      if (cur === boardId && get().view === 'board') return
      set({
        currentBoardId: boardId,
        view: 'board',
        navBack: pushHistory && cur ? [...get().navBack, cur].slice(-100) : get().navBack,
        navFwd: pushHistory ? [] : get().navFwd,
        selection: [],
        strokeSelection: [],
        editingNodeId: null,
        focusNodeId: null,
        searchFilter: ''
      })
    },

    back() {
      const stack = [...get().navBack]
      const prev = stack.pop()
      const cur = get().currentBoardId
      if (!prev) return
      set({ navBack: stack, navFwd: cur ? [...get().navFwd, cur] : get().navFwd })
      get().navigate(prev, false)
    },

    forward() {
      const stack = [...get().navFwd]
      const nxt = stack.pop()
      const cur = get().currentBoardId
      if (!nxt) return
      set({ navFwd: stack, navBack: cur ? [...get().navBack, cur] : get().navBack })
      get().navigate(nxt, false)
    },

    setView(v) {
      set({ view: v, selection: [], editingNodeId: null, focusNodeId: null })
    },

    createBoard(parentId, title) {
      const b = createBoard(title, parentId)
      commit(b.id, b, 'create', 'local')
      if (parentId) {
        get().setMeta((m) => {
          m.boardOrder[parentId] = [...(m.boardOrder[parentId] ?? []), b.id]
        })
      }
      return b
    },

    addBoards(boards) {
      for (const b of boards) commit(b.id, b, 'create', 'local')
    },

    archiveBoard(boardId) {
      if (boardId === get().meta?.rootBoardId) return
      get().setMeta((m) => {
        if (!m.archived.includes(boardId)) m.archived.push(boardId)
      })
      if (get().currentBoardId === boardId) {
        const parent = get().boards[boardId]?.parentBoardId
        get().navigate(parent ?? get().meta!.rootBoardId)
      }
    },

    moveBoard(boardId, parentId, beforeId) {
      const all = get().boards
      if (!all[boardId] || !all[parentId] || boardId === get().meta?.rootBoardId) return
      // Refuse to move a board into itself or its own descendants.
      let p: string | null = parentId
      while (p) {
        if (p === boardId) return
        p = all[p]?.parentBoardId ?? null
      }
      const oldParent = all[boardId].parentBoardId
      if (oldParent !== parentId) get().change(boardId, (b) => { b.parentBoardId = parentId })
      get().setMeta((m) => {
        if (oldParent) m.boardOrder[oldParent] = (m.boardOrder[oldParent] ?? []).filter((x) => x !== boardId)
        const siblings = Object.values(get().boards)
          .filter((b) => b.parentBoardId === parentId && b.id !== boardId)
          .map((b) => b.id)
        const order = (m.boardOrder[parentId] ?? []).filter((x) => x !== boardId && siblings.includes(x))
        for (const s of siblings) if (!order.includes(s)) order.push(s)
        const at = beforeId ? order.indexOf(beforeId) : -1
        if (at >= 0) order.splice(at, 0, boardId)
        else order.push(boardId)
        m.boardOrder[parentId] = order
      })
    },

    restoreBoard(boardId) {
      get().setMeta((m) => {
        m.archived = m.archived.filter((x) => x !== boardId)
      })
    },

    async deleteBoardForever(boardId) {
      const meta = get().meta
      if (!meta || boardId === meta.rootBoardId || !get().boards[boardId]) return
      const parent = get().boards[boardId].parentBoardId ?? meta.rootBoardId
      // Step off the board (and out of back/forward history) before it disappears.
      if (get().currentBoardId === boardId) get().navigate(get().boards[parent] ? parent : meta.rootBoardId, false)
      set({ navBack: get().navBack.filter((x) => x !== boardId), navFwd: get().navFwd.filter((x) => x !== boardId) })
      // Boards inside move up one level instead of vanishing from the tree.
      for (const child of Object.values(get().boards)) {
        if (child.parentBoardId === boardId) get().changeSilently(child.id, (b) => { b.parentBoardId = parent })
      }
      const t = timers.get(boardId)
      if (t) clearTimeout(t)
      timers.delete(boardId)
      await window.pb.board.deleteFile(boardId)
      const boards = { ...get().boards }
      const prev = boards[boardId] ?? null
      delete boards[boardId]
      const dirty = { ...get().dirty }
      delete dirty[boardId]
      set({ boards, dirty })
      emit({ boardId, prev, next: null, origin: 'local', kind: 'delete' })
      get().setMeta((m) => {
        m.archived = m.archived.filter((x) => x !== boardId)
        for (const k of Object.keys(m.boardOrder)) m.boardOrder[k] = m.boardOrder[k].filter((x) => x !== boardId)
      })
      history.clear(boardId)
    },

    async flushSaves() {
      const ids = [...new Set([...timers.keys(), ...Object.keys(get().dirty)])]
      for (const id of ids) {
        const t = timers.get(id)
        if (t) clearTimeout(t)
      }
      await Promise.all(ids.map((id) => saveBoard(id)))
      let metaError: string | null = null
      if (metaTimer) {
        clearTimeout(metaTimer)
        metaTimer = null
        const m = get().meta
        if (m) await window.pb.workspace.saveMeta(m).catch((e: Error) => { metaError = e.message })
      }
      const left = Object.keys(get().dirty).filter((id) => get().boards[id])
      return { ok: left.length === 0 && !metaError, error: get().saveError ?? metaError, unsaved: left.map((id) => get().boards[id].title) }
    },

    setSelection(ids) {
      if (ids.length && get().strokeSelection.length) set({ strokeSelection: [] })
      const cur = get().selection
      if (cur.length === ids.length && cur.every((x, i) => x === ids[i])) return
      const editing = get().editingNodeId
      if (editing && !ids.includes(editing)) {
        get().sealHistory()
        clearPendingKeys()
        set({ selection: ids, editingNodeId: null })
      } else set({ selection: ids })
    },
    setEditing(id) {
      if (get().editingNodeId !== id) {
        get().sealHistory()
        clearPendingKeys()
        if (id === null && typeof document !== 'undefined') {
          const a = document.activeElement as HTMLElement | null
          if (a && a.closest?.('.react-flow__node')) a.blur()
        }
        set({ editingNodeId: id })
      }
    },
    setFocus(id) {
      set({ focusNodeId: id, editingNodeId: null })
    },
    setTool(t) {
      set({ tool: t, editingNodeId: null })
    },
    setPen(color, size) {
      set({ penColor: color ?? get().penColor, penSize: size ?? get().penSize })
    },
    revealNode(boardId, nodeId) {
      get().navigate(boardId)
      set({ view: 'board', reveal: { boardId, nodeId, seq: ++revealSeq }, selection: [nodeId] })
    },
    setSearchFilter(q) {
      set({ searchFilter: q })
    },
    setDragging(on) {
      if (get().dragging !== on) set({ dragging: on })
    },
    setStrokeSelection(ids) {
      const cur = get().strokeSelection
      if (cur.length === ids.length && cur.every((x, i) => x === ids[i])) return
      set({ strokeSelection: ids })
    },
    setDrawStyle(patch) {
      set(patch)
    },
    setStampRef(ref) {
      set({ stampRef: ref })
    }
  }
})

/** Convenience: mutate one node on the current board. */
export function changeNode(boardId: string, nodeId: string, fn: (n: NodeRecord) => void, mergeKey?: string): void {
  useWorkspace.getState().change(
    boardId,
    (b) => {
      const n = b.nodes.find((x) => x.id === nodeId)
      if (n) fn(n)
    },
    mergeKey
  )
}

export function currentBoard(): Board | null {
  const s = useWorkspace.getState()
  return s.currentBoardId ? s.boards[s.currentBoardId] ?? null : null
}

export function boardPath(boards: Record<string, Board>, id: string): Board[] {
  const out: Board[] = []
  const seen = new Set<string>()
  let b: Board | undefined = boards[id]
  while (b && !seen.has(b.id)) {
    seen.add(b.id)
    out.unshift(b)
    b = b.parentBoardId ? boards[b.parentBoardId] : undefined
  }
  return out
}
