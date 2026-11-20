import { describe, it, expect } from 'vitest'
import { existsSync, readFileSync, writeFileSync } from 'fs'
import { join } from 'path'
import { strToU8, zipSync } from 'fflate'
import { createBoard } from '../../../src/shared/model'
import type { Board, NodeRecord } from '../../../src/shared/model'
import { newId } from '../../../src/shared/ids'
import { WorkspaceStore } from '../../../src/main/workspace/workspaceStore'
import {
  PackageError,
  assetIdsIn,
  buildPackageZip,
  collectBoardTree,
  exportPackage,
  importPackage,
  readManifest,
  readPackageZip,
  remapIds
} from '../../../src/main/workspace/packages'
import type { PackageContents, PackageManifest } from '../../../src/main/workspace/packages'
import { tmpRoot } from './tmp'

function node(id: string, type: string, data: Record<string, unknown> = {}, parentId?: string): NodeRecord {
  const n: NodeRecord = { id, type, x: 0, y: 0, w: 10, h: 10, z: 0, data, dataVersion: 1 }
  if (parentId) n.parentId = parentId
  return n
}

function manifest(over: Partial<PackageManifest> = {}): PackageManifest {
  return {
    format: 'planboard-package',
    version: 1,
    title: 'T',
    rootBoardId: 'root',
    createdAt: '2024-01-01T00:00:00.000Z',
    boardCount: 1,
    assetCount: 0,
    ...over
  }
}

function gatherIds(c: PackageContents): Set<string> {
  const ids = new Set<string>()
  for (const b of c.boards) {
    ids.add(b.id)
    for (const n of b.nodes) ids.add(n.id)
    for (const e of b.edges) ids.add(e.id)
    for (const s of b.strokes) ids.add(s.id)
    for (const f of b.frameOrder ?? []) ids.add(f)
  }
  return ids
}

describe('collectBoardTree', () => {
  it('walks portals and parentBoardId breadth-first, root first, cycle-safe', () => {
    const root = createBoard('Root', null, 'root')
    root.nodes.push(node('n1', 'board', { boardId: 'p1' }), node('n2', 'board', { boardId: 'p3' }))
    const p1 = createBoard('P1', 'root', 'p1')
    p1.nodes.push(node('n3', 'board', { boardId: 'p2' }))
    const p2 = createBoard('P2', 'p1', 'p2')
    p2.nodes.push(node('n4', 'board', { boardId: 'root' }))
    const p3 = createBoard('P3', 'root', 'p3')

    const tree = collectBoardTree('root', [root, p1, p2, p3])
    expect(tree.map((b) => b.id)).toEqual(['root', 'p1', 'p3', 'p2'])
  })

  it('returns [] for a missing root', () => {
    expect(collectBoardTree('nope', [createBoard('A', null, 'a')])).toEqual([])
  })
})

describe('assetIdsIn', () => {
  it('finds 64-hex ids nested in objects and arrays only', () => {
    const id1 = '1'.repeat(64)
    const id2 = 'a'.repeat(64)
    const b = createBoard('B', null, 'b')
    b.nodes.push(
      node('n', 'note', { a: id1, arr: [{ deep: id2 }, 'xyz', 'f'.repeat(63)], n: 5, nested: { list: [id1] } })
    )
    expect([...assetIdsIn([b])].sort()).toEqual([id1, id2].sort())
  })
})

describe('buildPackageZip / readPackageZip', () => {
  it('round-trips manifest, boards and assets', () => {
    const board = createBoard('T', null, 'rootboard')
    const key = 'b'.repeat(64) + '.png'
    board.nodes.push(node('n1', 'image', { assetId: key }))
    const bytes = new Uint8Array([9, 8, 7])
    const contents: PackageContents = {
      manifest: manifest({ rootBoardId: board.id, boardCount: 1, assetCount: 1, title: 'Pkg', description: 'd' }),
      boards: [board],
      assets: new Map([[key, bytes]])
    }

    const back = readPackageZip(buildPackageZip(contents))
    expect(back.manifest).toEqual(contents.manifest)
    expect(back.boards).toEqual([board])
    expect([...back.assets.keys()]).toEqual([key])
    expect(back.assets.get(key)).toEqual(bytes)
  })

  it('rejects corrupt bytes', () => {
    expect(() => readPackageZip(new Uint8Array([1, 2, 3, 4]))).toThrow(PackageError)
    expect(() => readPackageZip(new Uint8Array([1, 2, 3, 4]))).toThrow('This file is not a RoadWorks package')
  })

  it('rejects a manifest from a newer version', () => {
    const board = createBoard('T', null, 'root')
    const zip = zipSync({
      'manifest.json': strToU8(JSON.stringify(manifest({ version: 2 as unknown as 1 }))),
      [`boards/${board.id}.json`]: strToU8(JSON.stringify(board))
    })
    expect(() => readPackageZip(zip)).toThrow(PackageError)
    expect(() => readPackageZip(zip)).toThrow('newer version of RoadWorks')
  })

  it('rejects a manifest with the wrong format', () => {
    const board = createBoard('T', null, 'root')
    const zip = zipSync({
      'manifest.json': strToU8(JSON.stringify({ ...manifest(), format: 'something-else' })),
      [`boards/${board.id}.json`]: strToU8(JSON.stringify(board))
    })
    expect(() => readPackageZip(zip)).toThrow(PackageError)
  })

  it('rejects an entry whose name escapes the package', () => {
    const board = createBoard('T', null, 'root')
    const zip = zipSync({
      'manifest.json': strToU8(JSON.stringify(manifest())),
      [`boards/${board.id}.json`]: strToU8(JSON.stringify(board)),
      '../evil': strToU8('x')
    })
    expect(() => readPackageZip(zip)).toThrow(PackageError)
  })

  it('rejects a package whose root board is missing', () => {
    const board = createBoard('T', null, 'other')
    const zip = zipSync({
      'manifest.json': strToU8(JSON.stringify(manifest({ rootBoardId: 'root' }))),
      [`boards/${board.id}.json`]: strToU8(JSON.stringify(board))
    })
    expect(() => readPackageZip(zip)).toThrow(PackageError)
  })

  it('skips asset entries with malformed names', () => {
    const board = createBoard('T', null, 'root')
    const zip = zipSync({
      'manifest.json': strToU8(JSON.stringify(manifest())),
      [`boards/${board.id}.json`]: strToU8(JSON.stringify(board)),
      'assets/not-an-id.txt': strToU8('x'),
      ['assets/' + 'c'.repeat(64) + '.png']: strToU8('ok')
    })
    const back = readPackageZip(zip)
    expect([...back.assets.keys()]).toEqual(['c'.repeat(64) + '.png'])
  })
})

describe('remapIds', () => {
  it('keeps parents, edges, frameOrder, portal links and chart sources consistent', () => {
    const root = createBoard('Root', null, 'boardRoot')
    const child = createBoard('Child', 'boardRoot', 'boardChild')
    child.nodes.push(node('nodeChildNote', 'note', { tag: 'child-note' }))
    root.nodes.push(
      node('nodePortal', 'board', { boardId: 'boardChild' }),
      node('nodeNote', 'note', { tag: 'note' }),
      node('nodeChart', 'chart', { tag: 'chart', source: { nodeId: 'nodeNote' } }),
      node('nodeFrame', 'frame', { tag: 'frame' }),
      node('nodeNested', 'note', { tag: 'nested' }, 'nodeFrame')
    )
    root.edges.push({
      id: 'edge1',
      from: 'nodeChart',
      to: 'nodeNote',
      style: { line: 'solid', arrow: 'end', curve: 'bezier', width: 2 }
    })
    root.strokes.push({ id: 'stroke1', kind: 'pen', points: [[0, 0, 0.5]], color: '#fff', size: 1, opacity: 1 })
    root.frameOrder = ['nodeFrame']

    const contents: PackageContents = {
      manifest: manifest({ rootBoardId: 'boardRoot', boardCount: 2 }),
      boards: [root, child],
      assets: new Map([['d'.repeat(64) + '.png', new Uint8Array([1])]])
    }

    let seq = 0
    const remapped = remapIds(contents, () => `fresh${seq++}`)

    const oldIds = gatherIds(contents)
    const newIds = gatherIds(remapped)
    for (const id of newIds) expect(oldIds.has(id)).toBe(false)

    const nRoot = remapped.boards.find((b) => b.title === 'Root') as Board
    const nChild = remapped.boards.find((b) => b.title === 'Child') as Board
    expect(nRoot.id).not.toBe('boardRoot')
    expect(nChild.parentBoardId).toBe(nRoot.id)

    const portal = nRoot.nodes.find((n) => n.type === 'board') as NodeRecord
    expect(portal.data.boardId).toBe(nChild.id)

    const note = nRoot.nodes.find((n) => n.data.tag === 'note') as NodeRecord
    const chart = nRoot.nodes.find((n) => n.data.tag === 'chart') as NodeRecord
    expect(chart.data.source.nodeId).toBe(note.id)

    const frame = nRoot.nodes.find((n) => n.data.tag === 'frame') as NodeRecord
    const nested = nRoot.nodes.find((n) => n.data.tag === 'nested') as NodeRecord
    expect(nested.parentId).toBe(frame.id)
    expect(nRoot.frameOrder).toEqual([frame.id])

    expect(nRoot.edges[0].id).not.toBe('edge1')
    expect(nRoot.edges[0].from).toBe(chart.id)
    expect(nRoot.edges[0].to).toBe(note.id)
    expect(nRoot.strokes[0].id).not.toBe('stroke1')
    expect(remapped.manifest.rootBoardId).toBe(nRoot.id)
    expect(remapped.assets).toBe(contents.assets)

    // deep copy: no shared node data objects
    expect(nRoot.nodes[0].data).not.toBe(root.nodes[0].data)
  })
})

describe('exportPackage / importPackage', () => {
  it('copies assets into a second workspace and imports boards with new ids', async () => {
    const root1 = tmpRoot()
    const store1 = await WorkspaceStore.create(root1, 'W1')

    const asset = await store1.assets.importBytes(new Uint8Array([1, 2, 3, 4]), 'pic.png')
    const board = createBoard('Root', null)
    const child = createBoard('Child', board.id)
    board.nodes.push(
      node('img', 'image', { assetId: asset.id, nested: { list: [asset.id] } }),
      node('portal', 'board', { boardId: child.id })
    )

    const out = join(root1, 'exports', 'bundle.planboard')
    const result = await exportPackage(store1, board.id, [board, child], { title: 'Bundle', description: 'd' }, out)
    expect(result).toEqual({ boardCount: 2, assetCount: 1 })

    const root2 = tmpRoot()
    const store2 = await WorkspaceStore.create(root2, 'W2')
    const imported = await importPackage(store2, out, newId)
    expect(imported.boards).toHaveLength(2)
    expect(imported.rootBoardId).not.toBe(board.id)
    expect(imported.manifest.title).toBe('Bundle')

    const importedRoot = imported.boards.find((b) => b.title === 'Root') as Board
    const importedChild = imported.boards.find((b) => b.title === 'Child') as Board
    expect(importedChild.parentBoardId).toBe(importedRoot.id)
    const portal = importedRoot.nodes.find((n) => n.type === 'board') as NodeRecord
    expect(portal.data.boardId).toBe(importedChild.id)
    expect(portal.data.boardId).not.toBe(child.id)

    // assets are keyed by sha; the same bytes land in the second workspace.
    const srcFile = (await store1.assets.pathOf(asset.id)) as string
    const dstFile = join(root2, 'assets', asset.id + '.png')
    expect(existsSync(dstFile)).toBe(true)
    expect(readFileSync(dstFile)).toEqual(readFileSync(srcFile))

    // asset ids inside node data are untouched by the remap
    const img = importedRoot.nodes.find((n) => n.type === 'image') as NodeRecord
    expect(img.data.assetId).toBe(asset.id)
    expect(img.data.nested.list).toEqual([asset.id])

    // boards were persisted
    expect(existsSync(join(root2, 'boards', importedRoot.id + '.json'))).toBe(true)
  })
})

describe('readManifest', () => {
  it('reads only the manifest from a package file', async () => {
    const board = createBoard('T', null, 'root')
    const contents: PackageContents = {
      manifest: manifest({ rootBoardId: board.id, title: 'Tpl', description: 'desc', boardCount: 1 }),
      boards: [board],
      assets: new Map()
    }
    const path = join(tmpRoot(), 'tpl.planboard')
    writeFileSync(path, buildPackageZip(contents))
    const m = await readManifest(path)
    expect(m.title).toBe('Tpl')
    expect(m.description).toBe('desc')
    expect(m.rootBoardId).toBe(board.id)
  })
})
