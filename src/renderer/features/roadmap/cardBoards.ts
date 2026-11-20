import type { Board, NodeRecord } from '@shared/model'
import type { RoadmapDoc } from '@shared/roadmap/model'
import { mirrorIntoKanban, type MirrorColumn } from '@shared/roadmap/cardBoard'
import { contentBounds, titleNode } from '@shared/agent/ops'
import { useWorkspace } from '../../store/workspace'
import { makeNode } from '../../canvas/actions'
import { notify } from '../../store/notices'
import { useRoadmap } from './store'

const clean = (e: unknown): string => String((e as Error)?.message ?? e).replace(/^Error invoking remote method '[^']+': (\w*Error: )?/, '')

/** The project's own board (made on first use), which holds its plan boards and card boards. */
export async function ensureProjectBoard(projectId: string): Promise<string | null> {
  const p = useRoadmap.getState().roadmap?.doc.projects[projectId]
  const s = useWorkspace.getState()
  if (!p || !s.meta) return null
  if (p.boardId && s.boards[p.boardId]) return p.boardId
  const b = s.createBoard(s.meta.rootBoardId, p.name)
  const r = await window.pb.roadmap.apply('update', 'projects', projectId, { boardId: b.id }).catch((e) => (notify('warn', clean(e)), false as const))
  return r === false ? null : b.id
}

/** Makes a board from a template package under `parentId` (no navigation). Answers the new board's id. */
export async function boardFromTemplate(path: string, parentId: string, title?: string): Promise<string | null> {
  const s = useWorkspace.getState()
  try {
    const res = await window.pb.pkg.import(path)
    const boards = res.boards.map((b) => (b.id === res.rootBoardId ? { ...b, parentBoardId: parentId, title: title?.trim() || b.title } : b))
    s.addBoards(boards)
    s.setMeta((m) => {
      m.boardOrder[parentId] = [...(m.boardOrder[parentId] ?? []), res.rootBoardId]
    })
    return res.rootBoardId
  } catch (e) {
    notify('error', `Could not make the board: ${clean(e)}`)
    return null
  }
}

/** A link (portal) to `boardId` for the board `parent`, to the right of what is on it. */
export function boardLinkNode(parent: Board, boardId: string): NodeRecord {
  const bnd = contentBounds(parent)
  return makeNode('board', bnd ? bnd.x + bnd.w + 80 : 0, bnd ? bnd.y : 0, { boardId })
}

/** Puts a link to `boardId` on the board `parentId`: one undo step there. */
function addBoardLink(parentId: string, boardId: string): void {
  useWorkspace.getState().change(parentId, (d) => {
    d.nodes.push(boardLinkNode(d, boardId))
  })
}

/**
 * A roadmap card's board from a template, under the project's board `parentId` (no navigation): the template's
 * heading ("Bug triage", "Idea: name") shows the board's title, and `link` puts a link to it on the project's board
 * (an agent's call adds it as the agent's change). Answers the new board's id.
 */
export async function cardBoardFromTemplate(path: string, parentId: string, title: string, link: (parentId: string, boardId: string) => void = addBoardLink): Promise<string | null> {
  const id = await boardFromTemplate(path, parentId, title)
  if (!id) return null
  const s = useWorkspace.getState()
  const board = s.boards[id]
  const heading = titleNode(board)
  // Part of making the board, not a step of its own to undo.
  if (heading) {
    s.changeSilently(id, (d) => {
      const n = d.nodes.find((x) => x.id === heading.id)
      if (n) (n.data as { text: string }).text = board.title
    })
  }
  link(parentId, id)
  return id
}

/** Puts one roadmap card on its board's first kanban, in the column its status belongs in. */
export function mirrorCard(boardId: string, itemId: string, card: { title: string; status: RoadmapDoc['items'][string]['s'] }): boolean {
  const s = useWorkspace.getState()
  const b = s.boards[boardId]
  const kanban = b?.nodes.find((n) => n.type === 'kanban')
  if (!b || !kanban) return false
  let changed = false
  s.change(
    boardId,
    (draft) => {
      const node = draft.nodes.find((n) => n.id === kanban.id)
      const cols = (node?.data as { columns?: MirrorColumn[] } | undefined)?.columns
      if (cols) changed = mirrorIntoKanban(cols, itemId, card, new Date().toISOString())
    },
    undefined,
    { origin: 'local' }
  )
  return changed
}

let started = false

/**
 * Follows the roadmap (edits in the window and by agents alike): when a card with a linked board changes
 * status or title, or is newly linked, the board's kanban follows. Cards are not mirrored on startup, only
 * on changes, so opening a workspace never edits its boards.
 */
export function startCardBoardMirror(): void {
  if (started) return
  started = true
  const seen = new Map<string, string>()
  let primed = false
  let root: string | null = null
  useRoadmap.subscribe((st, prev) => {
    const doc = st.roadmap?.doc
    if (!doc || st.roadmap === prev.roadmap) return
    // Another workspace: learn its cards first, don't touch its boards.
    const ws = useWorkspace.getState().root
    if (ws !== root) {
      root = ws
      seen.clear()
      primed = false
    }
    for (const [id, it] of Object.entries(doc.items)) {
      if (!it?.board) {
        seen.delete(id)
        continue
      }
      const sig = `${it.board}|${it.s}|${it.t}`
      if (seen.get(id) === sig) continue
      seen.set(id, sig)
      if (primed) mirrorCard(it.board, id, { title: it.t, status: it.s })
    }
    primed = true
  })
}
