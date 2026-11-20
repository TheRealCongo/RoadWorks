import { promises as fsp } from 'fs'
import { basename } from 'path'
import { strFromU8, strToU8, unzipSync, zipSync, type Unzipped, type Zippable } from 'fflate'
import type { Board, EdgeRecord, NodeRecord, Stroke, Thread } from '../../shared/model'
import { nowIso } from '../../shared/model'
import { migrateBoard } from '../../shared/migrations'
import { writeAtomic } from './fsAtomic'
import type { WorkspaceStore } from './workspaceStore'

export class PackageError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'PackageError'
  }
}

export interface PackageManifest {
  format: 'planboard-package'
  version: 1
  title: string
  description?: string
  /** Template gallery group, e.g. "Planning", "Bugs". */
  category?: string
  rootBoardId: string
  createdAt: string
  boardCount: number
  assetCount: number
}

export interface PackageContents {
  manifest: PackageManifest
  boards: Board[]
  assets: Map<string, Uint8Array>
  /** A preview picture (thumb.png in the zip). Older builds ignore it. */
  thumb?: Uint8Array
}

const HEX64 = /^[0-9a-f]{64}$/
const ASSET_KEY = /^[0-9a-f]{64}(\.[a-z0-9]{1,8})?$/

function pushChild(map: Map<string, string[]>, parent: string, child: string): void {
  let list = map.get(parent)
  if (!list) {
    list = []
    map.set(parent, list)
  }
  if (!list.includes(child)) list.push(child)
}

/**
 * The root board plus every descendant board.
 * B is a child of A when B.parentBoardId === A.id, or A has a `board` node
 * whose data.boardId is B.id. Breadth-first, root first, cycle-safe.
 */
export function collectBoardTree(rootId: string, boards: Board[]): Board[] {
  const byId = new Map(boards.map((b) => [b.id, b]))
  if (!byId.has(rootId)) return []

  const children = new Map<string, string[]>()
  for (const b of boards) {
    if (b.parentBoardId && b.parentBoardId !== b.id) pushChild(children, b.parentBoardId, b.id)
    for (const n of b.nodes) {
      if (n.type !== 'board') continue
      const target = n.data && typeof n.data === 'object' ? (n.data as { boardId?: unknown }).boardId : undefined
      if (typeof target === 'string' && target !== b.id) pushChild(children, b.id, target)
    }
  }

  const out: Board[] = []
  const seen = new Set<string>()
  const queue: string[] = [rootId]
  while (queue.length > 0) {
    const id = queue.shift() as string
    if (seen.has(id)) continue
    seen.add(id)
    const board = byId.get(id)
    if (!board) continue
    out.push(board)
    for (const child of children.get(id) ?? []) if (!seen.has(child)) queue.push(child)
  }
  return out
}

/** Every 64-hex string found anywhere inside every node's data. */
export function assetIdsIn(boards: Board[]): Set<string> {
  const out = new Set<string>()
  const visit = (v: unknown): void => {
    if (typeof v === 'string') {
      if (HEX64.test(v)) out.add(v)
      return
    }
    if (Array.isArray(v)) {
      for (const x of v) visit(x)
      return
    }
    if (v && typeof v === 'object') {
      for (const x of Object.values(v as Record<string, unknown>)) visit(x)
    }
  }
  for (const board of boards) for (const node of board.nodes) visit(node.data)
  return out
}

export function buildPackageZip(c: PackageContents): Uint8Array {
  const files: Zippable = {}
  files['manifest.json'] = [strToU8(JSON.stringify(c.manifest, null, 2)), { level: 6 }]
  for (const board of c.boards) {
    files[`boards/${board.id}.json`] = [strToU8(JSON.stringify(board, null, 2)), { level: 6 }]
  }
  for (const [key, bytes] of c.assets) {
    files[`assets/${key}`] = [bytes, { level: 0 }]
  }
  if (c.thumb) files['thumb.png'] = [c.thumb, { level: 0 }]
  return zipSync(files)
}

function parseManifest(entries: Unzipped): PackageManifest {
  const entry = entries['manifest.json']
  if (!entry) throw new PackageError('This file is not a RoadWorks package')
  let manifest: PackageManifest
  try {
    manifest = JSON.parse(strFromU8(entry)) as PackageManifest
  } catch {
    throw new PackageError('This file is not a RoadWorks package')
  }
  if (!manifest || typeof manifest !== 'object' || manifest.format !== 'planboard-package') {
    throw new PackageError('This file is not a RoadWorks package')
  }
  if (typeof manifest.version === 'number' && manifest.version > 1) {
    throw new PackageError('This package was made by a newer version of RoadWorks')
  }
  return manifest
}

export function readPackageZip(bytes: Uint8Array): PackageContents {
  let entries: Unzipped
  try {
    entries = unzipSync(bytes)
  } catch {
    throw new PackageError('This file is not a RoadWorks package')
  }

  for (const name of Object.keys(entries)) {
    if (name.includes('..') || name.includes('\\') || name.startsWith('/')) {
      throw new PackageError(`Invalid entry name in package: ${name}`)
    }
  }

  const manifest = parseManifest(entries)

  const boards: Board[] = []
  for (const [name, data] of Object.entries(entries)) {
    if (!name.startsWith('boards/') || !name.endsWith('.json')) continue
    const label = name.slice('boards/'.length)
    try {
      boards.push(migrateBoard(JSON.parse(strFromU8(data))))
    } catch (e) {
      throw new PackageError(`Invalid board file ${label}: ${(e as Error).message}`)
    }
  }

  if (!boards.some((b) => b.id === manifest.rootBoardId)) {
    throw new PackageError('This package has no root board')
  }

  const assets = new Map<string, Uint8Array>()
  for (const [name, data] of Object.entries(entries)) {
    if (!name.startsWith('assets/')) continue
    const key = name.slice('assets/'.length)
    if (!ASSET_KEY.test(key)) continue
    assets.set(key, data)
  }

  return { manifest, boards, assets, ...(entries['thumb.png'] ? { thumb: entries['thumb.png'] } : {}) }
}

/** Deep copy with every board/node/edge/stroke id replaced by a fresh id. */
export function remapIds(c: PackageContents, newId: () => string): PackageContents {
  const boardMap = new Map<string, string>()
  for (const board of c.boards) boardMap.set(board.id, newId())
  const nodeMap = new Map<string, string>()
  for (const board of c.boards) for (const node of board.nodes) nodeMap.set(node.id, newId())

  const remap = (v: unknown): any => {
    if (typeof v === 'string') return boardMap.get(v) ?? nodeMap.get(v) ?? v
    if (Array.isArray(v)) return v.map(remap)
    if (v && typeof v === 'object') {
      const copy: Record<string, unknown> = {}
      for (const [key, value] of Object.entries(v as Record<string, unknown>)) copy[key] = remap(value)
      return copy
    }
    return v
  }

  const boards: Board[] = c.boards.map((board) => {
    const nodes: NodeRecord[] = board.nodes.map((n) => {
      const node: NodeRecord = {
        id: nodeMap.get(n.id) as string,
        type: n.type,
        x: n.x,
        y: n.y,
        w: n.w,
        h: n.h,
        z: n.z,
        data: remap(n.data),
        dataVersion: n.dataVersion
      }
      if (typeof n.parentId === 'string') {
        const parentId = nodeMap.get(n.parentId)
        if (parentId) node.parentId = parentId
      }
      if (typeof n.color === 'string') node.color = n.color
      if (n.locked === true) node.locked = true
      return node
    })

    const edges: EdgeRecord[] = board.edges.map((e) => {
      const edge: EdgeRecord = {
        id: newId(),
        from: nodeMap.get(e.from) ?? e.from,
        to: nodeMap.get(e.to) ?? e.to,
        style: { ...e.style }
      }
      if (e.label !== undefined) edge.label = e.label
      return edge
    })

    const strokes: Stroke[] = board.strokes.map((s) => ({
      ...s,
      id: newId(),
      points: s.points.map((p) => [p[0], p[1], p[2]] as [number, number, number])
    }))

    const threads: Thread[] = (board.threads ?? []).map((t) => {
      const anchor: Thread['anchor'] = { x: t.anchor.x, y: t.anchor.y }
      const nodeId = t.anchor.nodeId ? nodeMap.get(t.anchor.nodeId) : undefined
      if (nodeId) anchor.nodeId = nodeId
      return { ...t, id: newId(), anchor, comments: t.comments.map((c) => ({ ...c, id: newId(), mentions: [...c.mentions] })) }
    })

    const parentBoardId =
      board.parentBoardId && boardMap.has(board.parentBoardId) ? (boardMap.get(board.parentBoardId) as string) : null

    return {
      id: boardMap.get(board.id) as string,
      schemaVersion: board.schemaVersion,
      title: board.title,
      parentBoardId,
      nodes,
      edges,
      strokes,
      threads,
      viewport: { ...board.viewport },
      frameOrder: (board.frameOrder ?? [])
        .map((id) => nodeMap.get(id))
        .filter((id): id is string => typeof id === 'string'),
      createdAt: board.createdAt,
      updatedAt: board.updatedAt
    }
  })

  const rootBoardId = boardMap.get(c.manifest.rootBoardId) ?? newId()
  for (const board of boards) if (board.id === rootBoardId) board.parentBoardId = null

  return { manifest: { ...c.manifest, rootBoardId }, boards, assets: c.assets }
}

export async function exportPackage(
  store: WorkspaceStore,
  rootId: string,
  boards: Board[],
  meta: { title: string; description?: string; category?: string; thumb?: Uint8Array },
  outPath: string
): Promise<{ boardCount: number; assetCount: number }> {
  const tree = collectBoardTree(rootId, boards)
  const assets = new Map<string, Uint8Array>()
  for (const id of assetIdsIn(tree)) {
    const file = await store.assets.pathOf(id)
    if (!file) continue
    try {
      assets.set(basename(file), new Uint8Array(await fsp.readFile(file)))
    } catch {
      // unreadable assets are skipped
    }
  }

  const manifest: PackageManifest = {
    format: 'planboard-package',
    version: 1,
    title: meta.title,
    rootBoardId: rootId,
    createdAt: nowIso(),
    boardCount: tree.length,
    assetCount: assets.size
  }
  if (meta.description !== undefined) manifest.description = meta.description
  if (meta.category) manifest.category = meta.category

  await writeAtomic(outPath, buildPackageZip({ manifest, boards: tree, assets, thumb: meta.thumb }))
  return { boardCount: tree.length, assetCount: assets.size }
}

export async function importPackage(
  store: WorkspaceStore,
  path: string,
  newId: () => string
): Promise<{ rootBoardId: string; boards: Board[]; manifest: PackageManifest }> {
  const bytes = new Uint8Array(await fsp.readFile(path))
  const contents = remapIds(readPackageZip(bytes), newId)
  for (const [key, data] of contents.assets) await store.assets.importBytes(data, key)
  for (const board of contents.boards) await store.saveBoard(board)
  return { rootBoardId: contents.manifest.rootBoardId, boards: contents.boards, manifest: contents.manifest }
}

/** A package's preview: its own thumb.png, or else its root board for rendering one. */
export async function readPreviewSource(path: string): Promise<{ thumb: Uint8Array | null; root: Board | null }> {
  const c = readPackageZip(new Uint8Array(await fsp.readFile(path)))
  return { thumb: c.thumb ?? null, root: c.boards.find((b) => b.id === c.manifest.rootBoardId) ?? null }
}

/** Reads only manifest.json, for template listings. */
export async function readManifest(path: string): Promise<PackageManifest> {
  const bytes = new Uint8Array(await fsp.readFile(path))
  let entries: Unzipped
  try {
    entries = unzipSync(bytes, { filter: (file) => file.name === 'manifest.json' })
  } catch {
    throw new PackageError('This file is not a RoadWorks package')
  }
  return parseManifest(entries)
}
