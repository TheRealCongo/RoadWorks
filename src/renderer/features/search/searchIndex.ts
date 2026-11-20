import MiniSearch from 'minisearch'
import type { Board } from '@shared/model'
import { getNodeDef } from '../../nodes/registry'
import { nodeText } from './match'

export interface SearchHit {
  kind: 'board' | 'node' | 'task'
  id: string
  boardId: string
  nodeId?: string
  taskId?: string
  title: string
  snippet: string
  nodeType?: string
  score: number
}

interface Doc {
  id: string
  kind: SearchHit['kind']
  boardId: string
  nodeId?: string
  taskId?: string
  title: string
  text: string
  nodeType?: string
}

function docsFor(b: Board): Doc[] {
  const out: Doc[] = [{ id: 'b:' + b.id, kind: 'board', boardId: b.id, title: b.title, text: b.title }]
  for (const n of b.nodes) {
    const text = nodeText(n.type, n.data)
    const def = getNodeDef(n.type)
    if (text.trim()) {
      const title = text.split('\n').find((l) => l.trim()) ?? def?.label ?? n.type
      out.push({ id: 'n:' + b.id + ':' + n.id, kind: 'node', boardId: b.id, nodeId: n.id, title: title.slice(0, 120), text, nodeType: n.type })
    }
    const tasks = def?.tasks ? safeTasks(def.tasks, n.data) : []
    for (const t of tasks) {
      if (!t.text.trim()) continue
      out.push({ id: 't:' + b.id + ':' + n.id + ':' + t.id, kind: 'task', boardId: b.id, nodeId: n.id, taskId: t.id, title: t.text, text: t.text + ' ' + t.tags.join(' '), nodeType: n.type })
    }
  }
  return out
}

function safeTasks<T>(fn: (d: any) => T[], d: unknown): T[] {
  try {
    return fn(d)
  } catch {
    return []
  }
}

function snippet(text: string, q: string): string {
  const flat = text.replace(/\s+/g, ' ').trim()
  const words = q.toLowerCase().split(/\s+/).filter(Boolean)
  const low = flat.toLowerCase()
  const at = words.map((w) => low.indexOf(w)).filter((i) => i >= 0).sort((a, b) => a - b)[0] ?? 0
  const start = Math.max(0, at - 40)
  return (start > 0 ? '…' : '') + flat.slice(start, start + 140) + (start + 140 < flat.length ? '…' : '')
}

export class SearchIndex {
  private ms = new MiniSearch<Doc>({
    fields: ['title', 'text'],
    storeFields: ['kind', 'boardId', 'nodeId', 'taskId', 'title', 'text', 'nodeType'],
    searchOptions: { prefix: true, fuzzy: 0.2, boost: { title: 2 }, combineWith: 'AND' }
  })
  private byBoard = new Map<string, string[]>()

  rebuild(boards: Board[]): void {
    this.ms.removeAll()
    this.byBoard.clear()
    for (const b of boards) this.updateBoard(b)
  }

  updateBoard(b: Board): void {
    this.removeBoard(b.id)
    const docs = docsFor(b)
    this.ms.addAll(docs)
    this.byBoard.set(b.id, docs.map((d) => d.id))
  }

  removeBoard(id: string): void {
    const ids = this.byBoard.get(id)
    if (ids) for (const d of ids) this.ms.discard(d)
    this.byBoard.delete(id)
  }

  search(q: string, limit = 40): SearchHit[] {
    if (!q.trim()) return []
    return this.ms
      .search(q)
      .slice(0, limit)
      .map((r) => ({
        kind: r.kind,
        id: r.id,
        boardId: r.boardId,
        nodeId: r.nodeId,
        taskId: r.taskId,
        title: r.title,
        snippet: snippet(r.text, q),
        nodeType: r.nodeType,
        score: r.score
      }))
  }
}

/** Shared index, refreshed from the store when boards change. */
export const searchIndex = new SearchIndex()
let indexed: Record<string, Board> | null = null

export function refreshIndex(boards: Record<string, Board>): void {
  if (indexed === boards) return
  if (!indexed) {
    searchIndex.rebuild(Object.values(boards))
  } else {
    for (const [id, b] of Object.entries(boards)) if (indexed[id] !== b) searchIndex.updateBoard(b)
    for (const id of Object.keys(indexed)) if (!boards[id]) searchIndex.removeBoard(id)
  }
  indexed = boards
}

export function resetIndex(): void {
  indexed = null
}
