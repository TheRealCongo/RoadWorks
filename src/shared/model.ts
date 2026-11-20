import { newId } from './ids'
import type { AssetInfo } from './api'

export const SCHEMA_VERSION = 2

export interface Viewport {
  x: number
  y: number
  zoom: number
}

export interface NodeRecord<D = any> {
  id: string
  type: string
  x: number
  y: number
  w: number
  h: number
  z: number
  /** Frame or group this node sits in; x/y are then relative to the parent. */
  parentId?: string
  color?: string
  locked?: boolean
  data: D
  dataVersion: number
}

export interface EdgeStyle {
  line: 'solid' | 'dashed' | 'dotted'
  arrow: 'none' | 'end' | 'both'
  curve: 'straight' | 'bezier' | 'step'
  color?: string
  width: 1 | 2 | 3
}

export interface EdgeRecord {
  id: string
  from: string
  to: string
  label?: string
  style: EdgeStyle
}

export const STROKE_KINDS = [
  'pen', 'highlighter', 'line', 'arrow', 'rect', 'ellipse',
  'diamond', 'triangle', 'star', 'hexagon', 'polygon', 'callout', 'text', 'stamp'
] as const
export type StrokeKind = (typeof STROKE_KINDS)[number]

/** A library item: a built-in icon (set + name) or an imported file stored as an asset. */
export type LibraryRef =
  | { kind: 'icon'; set: string; name: string }
  | { kind: 'asset'; asset: AssetInfo; pixel?: boolean }

export interface Stroke {
  id: string
  kind: StrokeKind
  /** x, y, pressure in board space. Shapes use their first and last point as the box corners. */
  points: [number, number, number][]
  color: string
  size: number
  opacity: number
  /** Fill for closed shapes; null or missing is no fill. */
  fill?: string | null
  dash?: 'solid' | 'dashed' | 'dotted'
  arrowStart?: boolean
  /** Radians about the bounding-box centre. */
  rotation?: number
  text?: string
  fontSize?: number
  stamp?: LibraryRef
  /** Drawn under the nodes instead of over them. */
  behind?: boolean
}

export interface Author {
  id: string
  name: string
  color: string
  kind: 'person' | 'agent'
}

export interface Comment {
  id: string
  author: Author
  text: string
  /** Author ids or agent runner names mentioned with @. */
  mentions: string[]
  createdAt: string
  editedAt?: string
  deleted?: boolean
}

export interface Thread {
  id: string
  /** With nodeId, x/y are relative to the node's top-left; otherwise board coordinates. */
  anchor: { nodeId?: string; x: number; y: number }
  resolved: boolean
  resolvedBy?: Author
  createdAt: string
  comments: Comment[]
}

export interface Board {
  id: string
  schemaVersion: number
  title: string
  parentBoardId: string | null
  nodes: NodeRecord[]
  edges: EdgeRecord[]
  strokes: Stroke[]
  threads: Thread[]
  viewport: Viewport
  /** Ordered ids of frame nodes for PDF pages and presentation. */
  frameOrder?: string[]
  createdAt: string
  updatedAt: string
}

export interface WorkspaceMeta {
  schemaVersion: number
  name: string
  rootBoardId: string
  inboxBoardId?: string
  /** Child board order per parent board id. */
  boardOrder: Record<string, string[]>
  archived: string[]
  /** Tag name -> color. */
  tags: Record<string, string>
  createdAt: string
}

export const DEFAULT_EDGE_STYLE: EdgeStyle = {
  line: 'solid',
  arrow: 'end',
  curve: 'bezier',
  width: 2
}

export function nowIso(): string {
  return new Date().toISOString()
}

export function createBoard(title: string, parentBoardId: string | null, id: string = newId()): Board {
  const t = nowIso()
  return {
    id,
    schemaVersion: SCHEMA_VERSION,
    title,
    parentBoardId,
    nodes: [],
    edges: [],
    strokes: [],
    threads: [],
    viewport: { x: 0, y: 0, zoom: 1 },
    frameOrder: [],
    createdAt: t,
    updatedAt: t
  }
}

export function createWorkspaceMeta(name: string, rootBoardId: string): WorkspaceMeta {
  return {
    schemaVersion: SCHEMA_VERSION,
    name,
    rootBoardId,
    boardOrder: {},
    archived: [],
    tags: {},
    createdAt: nowIso()
  }
}
