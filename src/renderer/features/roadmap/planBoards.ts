import type { Board } from '@shared/model'
import { onBoardCommit, useWorkspace } from '../../store/workspace'
import { notify } from '../../store/notices'
import { useRoadmap } from './store'

const SAVE_DELAY_MS = 3000
const timers = new Map<string, ReturnType<typeof setTimeout>>()
let warned = false

/** The roadmap project whose board is `boardId` or one of its ancestors (only projects with a plan-board folder). */
function projectFor(boardId: string, parentHint: string | null): string | null {
  const doc = useRoadmap.getState().roadmap?.doc
  if (!doc) return null
  const owners = new Map<string, string>()
  for (const [id, p] of Object.entries(doc.projects)) if (p?.boardId && p.folder) owners.set(p.boardId, id)
  if (!owners.size) return null
  const boards = useWorkspace.getState().boards
  let cur: string | null = boardId
  let hops = 0
  while (cur && hops++ < 64) {
    const owner = owners.get(cur)
    if (owner) return owner
    cur = boards[cur]?.parentBoardId ?? (cur === boardId ? parentHint : null)
  }
  return null
}

/** The project board and every board under it. */
export function projectTree(rootId: string): Board[] {
  const boards = Object.values(useWorkspace.getState().boards)
  const out: Board[] = []
  const walk = (id: string): void => {
    const b = useWorkspace.getState().boards[id]
    if (!b) return
    out.push(b)
    for (const c of boards) if (c.parentBoardId === id) walk(c.id)
  }
  walk(rootId)
  return out
}

/** Writes the project's plan boards into its folder now. */
export async function savePlanBoardsNow(projectId: string, quiet = true): Promise<void> {
  const p = useRoadmap.getState().roadmap?.doc.projects[projectId]
  if (!p?.boardId || !p.folder) return
  try {
    const r = await window.pb.roadmap.savePlanBoards(projectId, projectTree(p.boardId))
    warned = false
    if (!quiet) notify('ok', `Saved ${r.written} plan board${r.written === 1 ? '' : 's'} to ${r.folder}.`)
  } catch (e) {
    if (!warned || !quiet) notify('warn', `Plan boards weren't copied to the project folder: ${String((e as Error).message).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')}`)
    warned = true
  }
}

let started = false

/** Every board change under a project's board re-saves that project's plan boards (after edits settle). */
export function startPlanBoardSync(): void {
  if (started) return
  started = true
  onBoardCommit((c) => {
    const pid = projectFor(c.boardId, (c.next ?? c.prev)?.parentBoardId ?? null)
    if (!pid) return
    const t = timers.get(pid)
    if (t) clearTimeout(t)
    timers.set(
      pid,
      setTimeout(() => {
        timers.delete(pid)
        void savePlanBoardsNow(pid)
      }, SAVE_DELAY_MS)
    )
  })
}
