import { Author, Board, Comment, DEFAULT_EDGE_STYLE, EdgeRecord, LibraryRef, NodeRecord, SCHEMA_VERSION, STROKE_KINDS, Stroke, Thread, WorkspaceMeta, nowIso } from './model'

export class BoardFormatError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'BoardFormatError'
  }
}

const isObj = (v: unknown): v is Record<string, any> => typeof v === 'object' && v !== null && !Array.isArray(v)
const num = (v: unknown, d: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : d)
const str = (v: unknown, d: string): string => (typeof v === 'string' ? v : d)

function migrateNode(raw: unknown): NodeRecord | null {
  if (!isObj(raw) || typeof raw.id !== 'string' || typeof raw.type !== 'string') return null
  const n: NodeRecord = {
    id: raw.id,
    type: raw.type,
    x: num(raw.x, 0),
    y: num(raw.y, 0),
    w: Math.max(1, num(raw.w, 200)),
    h: Math.max(1, num(raw.h, 120)),
    z: num(raw.z, 0),
    data: isObj(raw.data) || Array.isArray(raw.data) ? raw.data : {},
    dataVersion: num(raw.dataVersion, 1)
  }
  if (typeof raw.parentId === 'string') n.parentId = raw.parentId
  if (typeof raw.color === 'string') n.color = raw.color
  if (raw.locked === true) n.locked = true
  return n
}

function migrateEdge(raw: unknown): EdgeRecord | null {
  if (!isObj(raw) || typeof raw.id !== 'string' || typeof raw.from !== 'string' || typeof raw.to !== 'string') return null
  const style = isObj(raw.style) ? raw.style : {}
  const e: EdgeRecord = {
    id: raw.id,
    from: raw.from,
    to: raw.to,
    style: {
      line: ['solid', 'dashed', 'dotted'].includes(style.line) ? style.line : DEFAULT_EDGE_STYLE.line,
      arrow: ['none', 'end', 'both'].includes(style.arrow) ? style.arrow : DEFAULT_EDGE_STYLE.arrow,
      curve: ['straight', 'bezier', 'step'].includes(style.curve) ? style.curve : DEFAULT_EDGE_STYLE.curve,
      width: [1, 2, 3].includes(style.width) ? style.width : DEFAULT_EDGE_STYLE.width
    }
  }
  if (typeof style.color === 'string') e.style.color = style.color
  if (typeof raw.label === 'string') e.label = raw.label
  return e
}

function migrateLibraryRef(raw: unknown): LibraryRef | undefined {
  if (!isObj(raw)) return undefined
  if (raw.kind === 'icon' && typeof raw.set === 'string' && typeof raw.name === 'string') return { kind: 'icon', set: raw.set, name: raw.name }
  if (raw.kind === 'asset' && isObj(raw.asset) && typeof raw.asset.id === 'string') {
    const a = raw.asset
    const ref: LibraryRef = {
      kind: 'asset',
      asset: { id: a.id, ext: str(a.ext, ''), size: num(a.size, 0), mime: str(a.mime, 'application/octet-stream'), name: str(a.name, a.id) }
    }
    if (raw.pixel === true) ref.pixel = true
    return ref
  }
  return undefined
}

function migrateStroke(raw: unknown): Stroke | null {
  if (!isObj(raw) || typeof raw.id !== 'string' || !Array.isArray(raw.points)) return null
  const s: Stroke = {
    id: raw.id,
    kind: (STROKE_KINDS as readonly string[]).includes(raw.kind) ? raw.kind : 'pen',
    points: raw.points
      .filter((p: unknown) => Array.isArray(p) && p.length >= 2)
      .map((p: number[]) => [num(p[0], 0), num(p[1], 0), num(p[2], 0.5)] as [number, number, number]),
    color: str(raw.color, '#e8eaee'),
    size: num(raw.size, 4),
    opacity: num(raw.opacity, 1)
  }
  if (typeof raw.fill === 'string') s.fill = raw.fill
  if (['solid', 'dashed', 'dotted'].includes(raw.dash)) s.dash = raw.dash
  if (raw.arrowStart === true) s.arrowStart = true
  if (typeof raw.rotation === 'number' && Number.isFinite(raw.rotation)) s.rotation = raw.rotation
  if (typeof raw.text === 'string') s.text = raw.text
  if (typeof raw.fontSize === 'number' && raw.fontSize > 0) s.fontSize = raw.fontSize
  const stamp = migrateLibraryRef(raw.stamp)
  if (stamp) s.stamp = stamp
  if (raw.behind === true) s.behind = true
  return s
}

function migrateAuthor(raw: unknown): Author | null {
  if (!isObj(raw) || typeof raw.id !== 'string') return null
  return { id: raw.id, name: str(raw.name, 'Someone'), color: str(raw.color, '#8a94a6'), kind: raw.kind === 'agent' ? 'agent' : 'person' }
}

function migrateComment(raw: unknown): Comment | null {
  if (!isObj(raw) || typeof raw.id !== 'string') return null
  const author = migrateAuthor(raw.author)
  if (!author) return null
  const c: Comment = {
    id: raw.id,
    author,
    text: str(raw.text, ''),
    mentions: Array.isArray(raw.mentions) ? raw.mentions.filter((m: unknown) => typeof m === 'string') : [],
    createdAt: str(raw.createdAt, nowIso())
  }
  if (typeof raw.editedAt === 'string') c.editedAt = raw.editedAt
  if (raw.deleted === true) c.deleted = true
  return c
}

function migrateThread(raw: unknown, nodeIds: Set<string>): Thread | null {
  if (!isObj(raw) || typeof raw.id !== 'string') return null
  const a = isObj(raw.anchor) ? raw.anchor : {}
  const anchor: Thread['anchor'] = { x: num(a.x, 0), y: num(a.y, 0) }
  if (typeof a.nodeId === 'string' && nodeIds.has(a.nodeId)) anchor.nodeId = a.nodeId
  const t: Thread = {
    id: raw.id,
    anchor,
    resolved: raw.resolved === true,
    createdAt: str(raw.createdAt, nowIso()),
    comments: (Array.isArray(raw.comments) ? raw.comments : []).map(migrateComment).filter(Boolean) as Comment[]
  }
  const by = migrateAuthor(raw.resolvedBy)
  if (by) t.resolvedBy = by
  return t
}

/** Validates and upgrades a parsed board file. Throws BoardFormatError when unusable. */
export function migrateBoard(raw: unknown): Board {
  if (!isObj(raw)) throw new BoardFormatError('board is not an object')
  if (typeof raw.id !== 'string' || raw.id.length === 0) throw new BoardFormatError('board has no id')
  const version = num(raw.schemaVersion, 1)
  if (version > SCHEMA_VERSION) throw new BoardFormatError('newer')
  const nodes = (Array.isArray(raw.nodes) ? raw.nodes : []).map(migrateNode).filter(Boolean) as NodeRecord[]
  const ids = new Set(nodes.map((n) => n.id))
  for (const n of nodes) if (n.parentId && !ids.has(n.parentId)) delete n.parentId
  const edges = ((Array.isArray(raw.edges) ? raw.edges : []).map(migrateEdge).filter(Boolean) as EdgeRecord[]).filter(
    (e) => ids.has(e.from) && ids.has(e.to)
  )
  const strokes = (Array.isArray(raw.strokes) ? raw.strokes : []).map(migrateStroke).filter(Boolean) as Stroke[]
  const threads = (Array.isArray(raw.threads) ? raw.threads : []).map((t: unknown) => migrateThread(t, ids)).filter(Boolean) as Thread[]
  const vp = isObj(raw.viewport) ? raw.viewport : {}
  const t = nowIso()
  return {
    id: raw.id,
    schemaVersion: SCHEMA_VERSION,
    title: str(raw.title, 'Untitled'),
    parentBoardId: typeof raw.parentBoardId === 'string' ? raw.parentBoardId : null,
    nodes,
    edges,
    strokes,
    threads,
    viewport: { x: num(vp.x, 0), y: num(vp.y, 0), zoom: Math.min(4, Math.max(0.05, num(vp.zoom, 1))) },
    frameOrder: Array.isArray(raw.frameOrder) ? raw.frameOrder.filter((id: unknown) => typeof id === 'string' && ids.has(id)) : [],
    createdAt: str(raw.createdAt, t),
    updatedAt: str(raw.updatedAt, t)
  }
}

export function migrateWorkspace(raw: unknown): WorkspaceMeta {
  if (!isObj(raw)) throw new BoardFormatError('workspace.json is not an object')
  if (typeof raw.rootBoardId !== 'string') throw new BoardFormatError('workspace.json has no rootBoardId')
  const version = num(raw.schemaVersion, 1)
  if (version > SCHEMA_VERSION) throw new BoardFormatError('newer')
  const order: Record<string, string[]> = {}
  if (isObj(raw.boardOrder)) {
    for (const [k, v] of Object.entries(raw.boardOrder)) if (Array.isArray(v)) order[k] = v.filter((x) => typeof x === 'string')
  }
  const tags: Record<string, string> = {}
  if (isObj(raw.tags)) for (const [k, v] of Object.entries(raw.tags)) if (typeof v === 'string') tags[k] = v
  const meta: WorkspaceMeta = {
    schemaVersion: SCHEMA_VERSION,
    name: str(raw.name, 'Workspace'),
    rootBoardId: raw.rootBoardId,
    boardOrder: order,
    archived: Array.isArray(raw.archived) ? raw.archived.filter((x: unknown) => typeof x === 'string') : [],
    tags,
    createdAt: str(raw.createdAt, nowIso())
  }
  if (typeof raw.inboxBoardId === 'string') meta.inboxBoardId = raw.inboxBoardId
  // Older workspaces may carry `spaces` and `shared` (boards shared live with a team); RoadWorks is single-user, so
  // they are left out and the boards stay as ordinary local boards.
  return meta
}
