import type { Author, Board, EdgeRecord, NodeRecord, Stroke, StrokeKind } from '../model'
import { DEFAULT_EDGE_STYLE, STROKE_KINDS } from '../model'
import { arrange, type ArrangeItem, type ArrangeOptions, type SortKey } from '../arrange'
import { addReply, addThread, onNodesDeleted, resolveThread } from '../threads'
import type { TaskItem } from '../tasks'
import { markdownToDoc } from './markdownDoc'

/** A tool call the agent got wrong (bad id, bad type). Reported back as an error result. */
export class AgentError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'AgentError'
  }
}

/** What the operations need from their host (the app's node registry, or the hub's defaults). */
export interface OpsContext {
  author: Author
  newId(): string
  now(): string
  /** Default data for a node type, or null when the type doesn't exist here. */
  createData(type: string): unknown | null
  defaultSize(type: string): { w: number; h: number } | null
  dataVersion(type: string): number
  /** Plain text of a node; the first line is its title. */
  textOf(n: NodeRecord): string
  tasksOf(n: NodeRecord): TaskItem[]
}

type Rec = Record<string, unknown>
const isObj = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v)
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

/** How many results search and search_library give by default and the most they allow (the tool descriptions quote these). */
export const SEARCH_LIMIT = { fallback: 30, max: 100 } as const
export const LIBRARY_LIMIT = { fallback: 20, max: 60 } as const
/** The smallest width or height an agent can give a node (smaller sizes are refused, not ignored). */
export const MIN_NODE_SIZE = 5

/**
 * The limit argument of a list tool: the default when left out, else a whole number from 1 to the most. Anything
 * else is refused, so the agent is never handed fewer results than it asked for without knowing. (These tools have
 * no paging: an agent that wants more narrows the query instead.)
 */
export function listLimit(tool: string, v: unknown, { fallback, max }: { fallback: number; max: number }): number {
  if (v === undefined || v === null) return fallback
  if (!finite(v) || !Number.isInteger(v) || v < 1) throw new AgentError(`limit must be a whole number from 1 to ${max} (default ${fallback}); ${tool} was not run.`)
  if (v > max) throw new AgentError(`limit is ${v}; the most is ${max}. Give a limit up to ${max}, or narrow the query; ${tool} was not run.`)
  return v
}

/** w or h of an update: left out, or a number of at least MIN_NODE_SIZE; anything else is refused, never ignored. */
function sizeArg(v: unknown, key: 'w' | 'h', id: string): number | undefined {
  if (v === undefined) return undefined
  if (!finite(v)) throw new AgentError(`${key} must be a number (node ${id}); nothing was changed.`)
  if (Math.round(v) < MIN_NODE_SIZE) throw new AgentError(`${key} is ${v}; the smallest is ${MIN_NODE_SIZE} (node ${id}). Nothing was changed.`)
  return Math.round(v)
}

export function nodeById(b: Board, id: string): NodeRecord {
  const n = b.nodes.find((x) => x.id === id)
  if (!n) throw new AgentError(`No node with id "${id}" on this board.`)
  return n
}

export function absolutePos(b: Board, id: string): { x: number; y: number } {
  const map = new Map(b.nodes.map((n) => [n.id, n]))
  let n = map.get(id)
  let x = 0
  let y = 0
  const seen = new Set<string>()
  while (n && !seen.has(n.id)) {
    seen.add(n.id)
    x += n.x
    y += n.y
    n = n.parentId ? map.get(n.parentId) : undefined
  }
  return { x, y }
}

/** Bounds of the board's top-level content (nodes and strokes), or null when empty. */
export function contentBounds(b: Board): { x: number; y: number; w: number; h: number } | null {
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  for (const n of b.nodes) {
    if (n.parentId) continue
    x0 = Math.min(x0, n.x)
    y0 = Math.min(y0, n.y)
    x1 = Math.max(x1, n.x + n.w)
    y1 = Math.max(y1, n.y + n.h)
  }
  for (const s of b.strokes) {
    const r = strokeReach(s)
    for (const p of s.points) {
      x0 = Math.min(x0, p[0] - r)
      y0 = Math.min(y0, p[1] - r)
      x1 = Math.max(x1, p[0] + r)
      y1 = Math.max(y1, p[1] + r)
    }
  }
  return x0 === Infinity ? null : { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }
}

/**
 * The boards a render of `b` needs besides `b` to draw its board links (portals) as the app does: each linked
 * board and its child boards (for the "2 boards" count). Only what a link shows is kept: titles, parents and the
 * nodes without their data. Links to boards that are gone get nothing, so they still say "Board deleted".
 */
export function linkedBoards(b: Board, boards: Record<string, Board>): Board[] {
  const targets = new Set<string>()
  for (const n of b.nodes) {
    const id = n.type === 'board' ? (n.data as { boardId?: string })?.boardId : undefined
    if (id) targets.add(id)
  }
  return Object.values(boards)
    .filter((x) => targets.has(x.id) || (!!x.parentBoardId && targets.has(x.parentBoardId)))
    .map((x) => ({ ...x, nodes: x.nodes.map((n) => ({ ...n, data: {} })), edges: [], strokes: [], threads: [] }))
}

/** A board's title node: its biggest title heading, the topmost (then leftmost) of those. */
export function titleNode(b: Board): NodeRecord | undefined {
  const size = (n: NodeRecord): number => Number((n.data as { size?: number })?.size) || 1
  let best: { n: NodeRecord; x: number; y: number } | undefined
  for (const n of b.nodes) {
    if (n.type !== 'title') continue
    const p = absolutePos(b, n.id)
    if (!best || size(n) < size(best.n) || (size(n) === size(best.n) && (p.y < best.y || (p.y === best.y && p.x < best.x)))) best = { n, ...p }
  }
  return best?.n
}

/** How far a stroke's ink reaches from its points: half the pen width (a highlighter is drawn three times as wide). */
function strokeReach(s: Stroke): number {
  if (s.kind === 'highlighter') return s.size * 1.5
  if (s.kind === 'text') return 0
  return s.size / 2
}

/** Fills a node's data from plain text, the natural way for its type. */
export function dataWithText(type: string, data: unknown, text: string, ctx: Pick<OpsContext, 'newId'>): unknown {
  const d: Rec = isObj(data) ? { ...data } : {}
  switch (type) {
    case 'note':
      d.doc = markdownToDoc(text)
      return d
    case 'book': {
      const chapters = Array.isArray(d.chapters) && d.chapters.length ? [...(d.chapters as Rec[])] : [{ id: ctx.newId(), title: 'Chapter 1' }]
      chapters[0] = { ...chapters[0], doc: markdownToDoc(text) }
      d.chapters = chapters
      return d
    }
    case 'sticky':
    case 'title':
      d.text = text
      return d
    case 'code':
      d.code = text
      return d
    case 'frame':
      d.title = text
      return d
    case 'icon':
      d.label = text
      if (d.labelPos === 'none' || !d.labelPos) d.labelPos = 'below'
      return d
    case 'graphic':
      d.svg = text
      return d
    case 'link':
    case 'browser':
    case 'videolink':
      d.url = text.trim()
      return d
    case 'todo': {
      const lines = text.split('\n').map((l) => l.trim()).filter(Boolean)
      if (lines[0]?.startsWith('# ')) d.title = lines.shift()!.slice(2).trim()
      d.items = lines.map((l) => {
        const m = /^(?:[-*+]\s+)?(?:\[( |x|X)\]\s*)?(.*)$/.exec(l)!
        return { id: ctx.newId(), text: m[2], done: !!m[1] && m[1] !== ' ', priority: 0, tags: [] }
      })
      return d
    }
    case 'kanban': {
      const columns: Rec[] = []
      for (const raw of text.split('\n')) {
        const l = raw.trim()
        if (!l) continue
        if (l.startsWith('#')) columns.push({ id: ctx.newId(), title: l.replace(/^#+\s*/, ''), doneColumn: /done/i.test(l), cards: [] })
        else {
          if (!columns.length) columns.push({ id: ctx.newId(), title: 'To do', doneColumn: false, cards: [] })
          const m = /^(?:[-*+]\s+)?(?:\[( |x|X)\]\s*)?(.*)$/.exec(l)!
          ;(columns[columns.length - 1].cards as Rec[]).push({ id: ctx.newId(), text: m[2], done: !!m[1] && m[1] !== ' ', priority: 0, tags: [] })
        }
      }
      if (columns.length) d.columns = columns
      return d
    }
    default:
      if ('text' in d || !('title' in d)) d.text = text
      else d.title = text
      return d
  }
}

export interface NodeSpec {
  type: string
  ref?: string
  x?: number
  y?: number
  w?: number
  h?: number
  text?: string
  data?: Rec
  color?: string
  parent_id?: string
  parent_ref?: string
}

const HEX_COLOR = /^#[0-9a-f]{3,8}$/i

function colorOf(v: unknown): string | undefined {
  if (v === undefined) return undefined
  if (typeof v !== 'string' || !HEX_COLOR.test(v)) throw new AgentError(`The colour ${JSON.stringify(v)} is not a hex colour like #e5605a.`)
  return v
}

/** Adds nodes; returns their ids (with each spec's ref). */
export function addNodes(b: Board, specs: NodeSpec[], ctx: OpsContext): { id: string; type: string; ref?: string }[] {
  if (!Array.isArray(specs) || specs.length === 0) throw new AgentError('nodes must be a non-empty list.')
  const refs = new Map<string, string>()
  const out: { id: string; type: string; ref?: string }[] = []
  const bounds = contentBounds(b)
  let cursor = bounds ? { x: bounds.x + bounds.w + 80, y: bounds.y } : { x: 0, y: 0 }
  let z = b.nodes.reduce((m, n) => Math.max(m, n.z), 0)
  for (const s of specs) {
    if (!isObj(s) || typeof s.type !== 'string') throw new AgentError('Each node needs a type.')
    const base = ctx.createData(s.type)
    if (base === null) throw new AgentError(`Unknown node type "${s.type}". Call get_context for the list.`)
    let data: unknown = isObj(base) && isObj(s.data) ? { ...base, ...s.data } : (s.data ?? base)
    if (typeof s.text === 'string') data = dataWithText(s.type, data, s.text, ctx)
    const size = ctx.defaultSize(s.type) ?? { w: 280, h: 200 }
    let parentId = s.parent_id
    if (s.parent_ref) {
      parentId = refs.get(s.parent_ref)
      if (!parentId) throw new AgentError(`No frame with ref "${s.parent_ref}" earlier in this call: a frame comes before the cards in it.`)
    }
    if (parentId && !b.nodes.some((n) => n.id === parentId)) throw new AgentError(`No frame with id "${parentId}".`)
    const w = finite(s.w) && s.w > 4 ? Math.round(s.w) : size.w
    const h = finite(s.h) && s.h > 4 ? Math.round(s.h) : size.h
    let x: number
    let y: number
    if (finite(s.x) && finite(s.y)) {
      x = Math.round(s.x)
      y = Math.round(s.y)
    } else if (parentId) {
      x = 24
      y = 56
    } else {
      x = Math.round(cursor.x)
      y = Math.round(cursor.y)
      cursor = { x: cursor.x, y: cursor.y + h + 24 }
    }
    const n: NodeRecord = { id: ctx.newId(), type: s.type, x, y, w, h, z: s.type === 'frame' ? -1 : ++z, data, dataVersion: ctx.dataVersion(s.type) }
    if (parentId) n.parentId = parentId
    const color = colorOf(s.color)
    if (color) n.color = color
    b.nodes.push(n)
    if (s.type === 'frame') b.frameOrder = [...(b.frameOrder ?? []), n.id]
    if (s.ref) refs.set(s.ref, n.id)
    out.push(s.ref ? { id: n.id, type: n.type, ref: s.ref } : { id: n.id, type: n.type })
  }
  return out
}

export interface NodeUpdate {
  id: string
  x?: number
  y?: number
  w?: number
  h?: number
  text?: string
  data_patch?: Rec
  color?: string | null
  locked?: boolean
}

export function updateNodes(b: Board, updates: NodeUpdate[], ctx: OpsContext): string[] {
  if (!Array.isArray(updates)) throw new AgentError('updates must be a list.')
  // Sizes are checked for every update before any node changes, so a refused call changes nothing.
  const sizes = updates.map((u) => [sizeArg(u?.w, 'w', String(u?.id)), sizeArg(u?.h, 'h', String(u?.id))] as const)
  const done: string[] = []
  for (const [i, u] of updates.entries()) {
    const n = nodeById(b, u.id)
    if (finite(u.x)) n.x = Math.round(u.x)
    if (finite(u.y)) n.y = Math.round(u.y)
    if (sizes[i][0] !== undefined) n.w = sizes[i][0]
    if (sizes[i][1] !== undefined) n.h = sizes[i][1]
    if (u.color === null) delete n.color
    else if (u.color !== undefined) n.color = colorOf(u.color)
    if (typeof u.locked === 'boolean') {
      if (u.locked) n.locked = true
      else delete n.locked
    }
    if (isObj(u.data_patch)) n.data = isObj(n.data) ? { ...(n.data as Rec), ...u.data_patch } : u.data_patch
    if (typeof u.text === 'string') n.data = dataWithText(n.type, n.data, u.text, ctx)
    done.push(n.id)
  }
  return done
}

/** Deletes nodes (children move up, keeping their place), edges, strokes and threads by id. */
export function deleteItems(b: Board, ids: string[]): { nodes: number; edges: number; strokes: number; threads: number; missing: string[] } {
  const set = new Set(ids)
  const known = new Set([...b.nodes.map((n) => n.id), ...b.edges.map((e) => e.id), ...b.strokes.map((s) => s.id), ...b.threads.map((t) => t.id)])
  const missing = ids.filter((id) => !known.has(id))
  const kill = new Set(b.nodes.filter((n) => set.has(n.id)).map((n) => n.id))
  if (kill.size) {
    onNodesDeleted(b, [...kill])
    for (const n of b.nodes) {
      if (kill.has(n.id) || !n.parentId || !kill.has(n.parentId)) continue
      const abs = absolutePos(b, n.id)
      let p = b.nodes.find((x) => x.id === n.parentId)
      while (p && kill.has(p.id)) p = p.parentId ? b.nodes.find((x) => x.id === p!.parentId) : undefined
      if (p) {
        const pa = absolutePos(b, p.id)
        n.x = abs.x - pa.x
        n.y = abs.y - pa.y
        n.parentId = p.id
      } else {
        n.x = abs.x
        n.y = abs.y
        delete n.parentId
      }
    }
    b.nodes = b.nodes.filter((n) => !kill.has(n.id))
    b.frameOrder = (b.frameOrder ?? []).filter((id) => !kill.has(id))
  }
  const edgesBefore = b.edges.length
  b.edges = b.edges.filter((e) => !set.has(e.id) && !kill.has(e.from) && !kill.has(e.to))
  const strokesBefore = b.strokes.length
  b.strokes = b.strokes.filter((s) => !set.has(s.id))
  const threadsBefore = b.threads.length
  b.threads = b.threads.filter((t) => !set.has(t.id))
  return { nodes: kill.size, edges: edgesBefore - b.edges.length, strokes: strokesBefore - b.strokes.length, threads: threadsBefore - b.threads.length, missing }
}

export interface EdgeSpec {
  from: string
  to: string
  label?: string
  line?: 'solid' | 'dashed' | 'dotted'
  arrow?: 'none' | 'end' | 'both'
  curve?: 'straight' | 'bezier' | 'step'
  color?: string
}

export function connect(b: Board, edges: EdgeSpec[], ctx: OpsContext): string[] {
  const out: string[] = []
  for (const e of edges ?? []) {
    nodeById(b, e.from)
    nodeById(b, e.to)
    if (e.from === e.to) throw new AgentError('An edge needs two different nodes.')
    if (b.edges.some((x) => x.from === e.from && x.to === e.to)) continue
    const rec: EdgeRecord = {
      id: ctx.newId(),
      from: e.from,
      to: e.to,
      style: {
        ...DEFAULT_EDGE_STYLE,
        ...(e.line ? { line: e.line } : {}),
        ...(e.arrow ? { arrow: e.arrow } : {}),
        ...(e.curve ? { curve: e.curve } : {}),
        ...(typeof e.color === 'string' ? { color: e.color } : {})
      }
    }
    if (typeof e.label === 'string' && e.label) rec.label = e.label
    b.edges.push(rec)
    out.push(rec.id)
  }
  return out
}

export interface ShapeSpec {
  kind: string
  points?: number[][]
  x?: number
  y?: number
  w?: number
  h?: number
  text?: string
  font_size?: number
  color?: string
  size?: number
  fill?: string
  dash?: 'solid' | 'dashed' | 'dotted'
  opacity?: number
  rotation?: number
  arrow_start?: boolean
  behind?: boolean
}

const BOXED = new Set(['rect', 'ellipse', 'diamond', 'triangle', 'star', 'hexagon', 'callout'])

export function draw(b: Board, shapes: ShapeSpec[], ctx: OpsContext): string[] {
  const out: string[] = []
  for (const s of shapes ?? []) {
    if (!(STROKE_KINDS as readonly string[]).includes(s.kind) || s.kind === 'stamp') throw new AgentError(`Unknown shape kind "${s.kind}".`)
    let points: [number, number, number][]
    if (BOXED.has(s.kind) && finite(s.x) && finite(s.y) && finite(s.w) && finite(s.h)) {
      points = [[s.x, s.y, 0.5], [s.x + s.w, s.y + s.h, 0.5]]
      if (s.kind === 'callout') points.push([s.x + s.w * 0.2, s.y + s.h + Math.max(24, s.h * 0.4), 0.5])
    } else if (s.kind === 'text') {
      if (!finite(s.x) || !finite(s.y) || typeof s.text !== 'string') throw new AgentError('text shapes need x, y and text.')
      points = [[s.x, s.y, 0.5]]
    } else if (Array.isArray(s.points) && s.points.length >= (s.kind === 'polygon' ? 3 : 2)) {
      points = s.points.map((p) => [Number(p[0]) || 0, Number(p[1]) || 0, finite(p[2]) ? p[2] : 0.5])
    } else throw new AgentError(`${s.kind} needs ${BOXED.has(s.kind) ? 'x, y, w and h' : 'points'}.`)
    const st: Stroke = {
      id: ctx.newId(),
      kind: s.kind as StrokeKind,
      points,
      color: typeof s.color === 'string' ? s.color : '#e8eaee',
      size: finite(s.size) && s.size > 0 ? s.size : s.kind === 'text' ? 1 : 3,
      opacity: finite(s.opacity) ? Math.max(0.05, Math.min(1, s.opacity)) : 1
    }
    if (typeof s.fill === 'string') st.fill = s.fill
    if (s.dash && s.dash !== 'solid') st.dash = s.dash
    if (finite(s.rotation) && s.rotation) st.rotation = (s.rotation * Math.PI) / 180
    if (s.kind === 'text') {
      st.text = s.text
      st.fontSize = finite(s.font_size) && s.font_size > 4 ? s.font_size : 20
    }
    if (s.arrow_start) st.arrowStart = true
    if (s.behind) st.behind = true
    b.strokes.push(st)
    out.push(st.id)
  }
  return out
}

export function createFrame(b: Board, args: { title: string; ids?: string[]; x?: number; y?: number; w?: number; h?: number }, ctx: OpsContext): string {
  const id = ctx.newId()
  const data = { ...((ctx.createData('frame') as Rec) ?? {}), title: args.title }
  let rect: { x: number; y: number; w: number; h: number }
  const ids = args.ids ?? []
  for (const i of ids) nodeById(b, i)
  if (ids.length) {
    let x0 = Infinity
    let y0 = Infinity
    let x1 = -Infinity
    let y1 = -Infinity
    for (const i of ids) {
      const n = nodeById(b, i)
      const p = absolutePos(b, i)
      x0 = Math.min(x0, p.x)
      y0 = Math.min(y0, p.y)
      x1 = Math.max(x1, p.x + n.w)
      y1 = Math.max(y1, p.y + n.h)
    }
    rect = { x: x0 - 40, y: y0 - 56, w: x1 - x0 + 80, h: y1 - y0 + 96 }
  } else if (finite(args.x) && finite(args.y)) {
    rect = { x: args.x, y: args.y, w: finite(args.w) ? args.w : 640, h: finite(args.h) ? args.h : 420 }
  } else {
    const bnd = contentBounds(b)
    rect = { x: bnd ? bnd.x + bnd.w + 80 : 0, y: bnd ? bnd.y : 0, w: 640, h: 420 }
  }
  const minZ = Math.min(0, ...b.nodes.filter((n) => ids.includes(n.id)).map((n) => n.z))
  b.nodes.push({ id, type: 'frame', x: Math.round(rect.x), y: Math.round(rect.y), w: Math.round(rect.w), h: Math.round(rect.h), z: minZ - 1, data, dataVersion: ctx.dataVersion('frame') })
  for (const i of ids) {
    const n = nodeById(b, i)
    const abs = absolutePos(b, i)
    n.x = Math.round(abs.x - rect.x)
    n.y = Math.round(abs.y - rect.y)
    n.parentId = id
  }
  b.frameOrder = [...(b.frameOrder ?? []), id]
  return id
}

export function comment(b: Board, args: { text: string; thread_id?: string; node_id?: string; x?: number; y?: number }, ctx: OpsContext): { thread_id: string; comment_id: string } {
  if (!args.text?.trim()) throw new AgentError('A comment needs text.')
  if (args.thread_id) {
    const c = addReply(b, args.thread_id, ctx.author, args.text.trim(), [], ctx.now())
    if (!c) throw new AgentError(`No thread with id "${args.thread_id}".`)
    return { thread_id: args.thread_id, comment_id: c.id }
  }
  let anchor: { nodeId?: string; x: number; y: number }
  if (args.node_id) {
    const n = nodeById(b, args.node_id)
    anchor = { nodeId: n.id, x: Math.round(n.w - 12), y: 12 }
  } else if (finite(args.x) && finite(args.y)) anchor = { x: Math.round(args.x), y: Math.round(args.y) }
  else throw new AgentError('Give thread_id to reply, or node_id or x/y to start a thread.')
  const t = addThread(b, anchor, ctx.author, args.text.trim(), [], ctx.now())
  return { thread_id: t.id, comment_id: t.comments[0].id }
}

export function resolve(b: Board, threadId: string, ctx: OpsContext): void {
  if (!resolveThread(b, threadId, ctx.author)) throw new AgentError(`No thread with id "${threadId}".`)
}

/** Arrange items for the shared layout code (absolute coordinates). */
export function arrangeItems(b: Board, ids: string[], ctx: OpsContext): ArrangeItem[] {
  return ids.map((id) => {
    const n = nodeById(b, id)
    const p = absolutePos(b, id)
    const tasks = ctx.tasksOf(n)
    const open = tasks.filter((t) => !t.done)
    const it: ArrangeItem = { id, x: p.x, y: p.y, w: n.w, h: n.h, type: n.type, title: ctx.textOf(n).split('\n')[0] }
    if (n.color) it.color = n.color
    const tags = [...new Set(tasks.flatMap((t) => t.tags))]
    if (tags.length) it.tags = tags
    if (tasks.length) {
      it.done = open.length === 0
      it.priority = Math.max(0, ...(open.length ? open : tasks).map((t) => t.priority))
    }
    const due = open.map((t) => t.due).filter((d): d is string => !!d).sort()[0]
    if (due) it.due = due
    if (n.locked) it.locked = true
    return it
  })
}

export function arrangeOp(
  b: Board,
  args: { ids?: string[]; frame_id?: string; mode: ArrangeOptions['mode']; sort_by?: SortKey; direction?: 'LR' | 'TB'; group_frames?: boolean },
  ctx: OpsContext
): number {
  let ids = args.ids ?? []
  for (const i of ids) nodeById(b, i)
  let origin: { x: number; y: number } | undefined
  let frame: NodeRecord | undefined
  if (!ids.length && args.frame_id) {
    frame = nodeById(b, args.frame_id)
    ids = b.nodes.filter((n) => n.parentId === frame!.id).map((n) => n.id)
    const fp = absolutePos(b, frame.id)
    origin = { x: fp.x + 24, y: fp.y + 56 }
  }
  if (!ids.length) ids = b.nodes.filter((n) => !n.parentId).map((n) => n.id)
  if (!ids.length) return 0
  const r = arrange(arrangeItems(b, ids, ctx), b.edges.map((e) => ({ from: e.from, to: e.to })), {
    mode: args.mode,
    sortBy: args.sort_by,
    direction: args.direction,
    groupFrames: args.group_frames,
    origin
  })
  for (const [id, p] of Object.entries(r.positions)) {
    const n = nodeById(b, id)
    if (n.locked) continue
    const pa = n.parentId ? absolutePos(b, n.parentId) : { x: 0, y: 0 }
    n.x = Math.round(p.x - pa.x)
    n.y = Math.round(p.y - pa.y)
  }
  if (args.group_frames && r.groups?.length) {
    for (const g of r.groups) createFrame(b, { title: g.label, ids: g.ids }, ctx)
  }
  if (frame) {
    let right = 0
    let bottom = 0
    for (const n of b.nodes) if (n.parentId === frame.id) {
      right = Math.max(right, n.x + n.w)
      bottom = Math.max(bottom, n.y + n.h)
    }
    frame.w = Math.max(frame.w, right + 24)
    frame.h = Math.max(frame.h, bottom + 24)
  }
  return Object.keys(r.positions).length
}

/** A compact description of a board for agents. */
export function summarizeBoard(b: Board, ctx: OpsContext, detail: 'summary' | 'full' = 'summary'): Rec {
  const text = (n: NodeRecord): string => {
    try {
      return ctx.textOf(n)
    } catch {
      return ''
    }
  }
  return {
    id: b.id,
    title: b.title,
    bounds: contentBounds(b),
    nodes: b.nodes.map((n) => {
      const t = text(n)
      const out: Rec = { id: n.id, type: n.type, x: n.x, y: n.y, w: n.w, h: n.h, title: t.split('\n')[0].slice(0, 120) }
      const body = t.split('\n').slice(1).join('\n').trim()
      if (body) out.text = body.length > 1200 ? body.slice(0, 1200) + '…' : body
      if (n.parentId) out.parent_id = n.parentId
      if (n.color) out.color = n.color
      if (n.locked) out.locked = true
      const tasks = ctx.tasksOf(n)
      if (tasks.length) out.tasks = tasks.map((x) => ({ id: x.id, text: x.text, done: x.done, ...(x.due ? { due: x.due } : {}), ...(x.priority ? { priority: x.priority } : {}), ...(x.tags.length ? { tags: x.tags } : {}) }))
      if (detail === 'full') out.data = n.data
      return out
    }),
    edges: b.edges.map((e) => ({ id: e.id, from: e.from, to: e.to, ...(e.label ? { label: e.label } : {}) })),
    strokes: b.strokes.map((s) => ({ id: s.id, kind: s.kind, points: s.points.length, size: s.size, color: s.color, ...(s.text ? { text: s.text } : {}), bounds: strokeBox(s) })),
    frames: (b.frameOrder ?? []).filter((id) => b.nodes.some((n) => n.id === id)),
    threads: (b.threads ?? []).map((t) => ({
      id: t.id,
      resolved: t.resolved,
      anchor: t.anchor,
      comments: t.comments.filter((c) => !c.deleted).map((c) => ({ id: c.id, author: c.author.name, text: c.text, at: c.createdAt }))
    }))
  }
}

/** The box the ink covers. A pen tap is one point, so without the pen width it would read as a 0 x 0 box. */
function strokeBox(s: Stroke): { x: number; y: number; w: number; h: number } {
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  const r = strokeReach(s)
  for (const p of s.points) {
    x0 = Math.min(x0, p[0] - r)
    y0 = Math.min(y0, p[1] - r)
    x1 = Math.max(x1, p[0] + r)
    y1 = Math.max(y1, p[1] + r)
  }
  if (x0 === Infinity) return { x: 0, y: 0, w: 0, h: 0 }
  return { x: Math.round(x0), y: Math.round(y0), w: Math.round(x1 - x0), h: Math.round(y1 - y0) }
}
