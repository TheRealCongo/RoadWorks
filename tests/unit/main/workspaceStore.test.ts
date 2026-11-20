import { describe, it, expect } from 'vitest'
import { writeFileSync, readdirSync, existsSync, readFileSync } from 'fs'
import { join } from 'path'
import { WorkspaceStore } from '../../../src/main/workspace/workspaceStore'
import { createBoard } from '../../../src/shared/model'
import { tmpRoot } from './tmp'

describe('WorkspaceStore', () => {
  it('create then open round-trips the root board and meta', async () => {
    const root = tmpRoot()
    const s = await WorkspaceStore.create(root, 'Ops')
    const r = await new WorkspaceStore(root).open()
    expect(r.root).toBe(root)
    expect(r.meta.name).toBe('Ops')
    expect(r.boards).toHaveLength(1)
    expect(r.boards[0].id).toBe(r.meta.rootBoardId)
    expect(r.recovered).toEqual([])
    expect(existsSync(join(root, 'workspace.json'))).toBe(true)
    expect(existsSync(join(root, 'boards', r.meta.rootBoardId + '.json'))).toBe(true)
    expect(s.root).toBe(root)
  })

  it('board titles with windows-illegal characters round-trip (file named by id)', async () => {
    const root = tmpRoot()
    const s = await WorkspaceStore.create(root, 'W')
    const b = createBoard('CON: plan? <v2> | "x" Опер', null)
    await s.saveBoard(b)
    const r = await new WorkspaceStore(root).open()
    const got = r.boards.find((x) => x.id === b.id)!
    expect(got.title).toBe('CON: plan? <v2> | "x" Опер')
    expect(readdirSync(join(root, 'boards'))).toContain(b.id + '.json')
  })

  it('a corrupt board is moved aside and recovered from its latest snapshot', async () => {
    const root = tmpRoot()
    const s = await WorkspaceStore.create(root, 'W')
    const b = createBoard('Recover me', null)
    b.nodes.push({ id: 'n1', type: 'note', x: 0, y: 0, w: 10, h: 10, z: 0, data: {}, dataVersion: 1 })
    await s.saveBoard(b)
    await s.snapshots.maybeSnapshot(b, true)
    writeFileSync(join(root, 'boards', b.id + '.json'), '{ this is not json', 'utf8')
    const r = await new WorkspaceStore(root).open()
    const got = r.boards.find((x) => x.id === b.id)!
    expect(got.title).toBe('Recover me')
    expect(got.nodes).toHaveLength(1)
    expect(r.recovered).toHaveLength(1)
    expect(r.recovered[0].boardId).toBe(b.id)
    expect(r.recovered[0].from).toBe('snapshot')
    expect(existsSync(r.recovered[0].movedTo)).toBe(true)
    expect(readFileSync(r.recovered[0].movedTo, 'utf8')).toBe('{ this is not json')
  })

  it('a corrupt board with no snapshot opens empty and is reported', async () => {
    const root = tmpRoot()
    await WorkspaceStore.create(root, 'W')
    writeFileSync(join(root, 'boards', 'zzzzzzzzzzzz.json'), 'garbage', 'utf8')
    const r = await new WorkspaceStore(root).open()
    const got = r.boards.find((x) => x.id === 'zzzzzzzzzzzz')!
    expect(got.nodes).toEqual([])
    expect(r.recovered[0].from).toBe('empty')
  })

  it('ignores stray .tmp files in boards/', async () => {
    const root = tmpRoot()
    await WorkspaceStore.create(root, 'W')
    writeFileSync(join(root, 'boards', 'abc.json.tmp'), 'partial', 'utf8')
    const r = await new WorkspaceStore(root).open()
    expect(r.boards).toHaveLength(1)
    expect(r.recovered).toEqual([])
  })

  it('open fails clearly when workspace.json is missing', async () => {
    await expect(new WorkspaceStore(tmpRoot()).open()).rejects.toThrow(/workspace\.json/)
  })

  it('saveMeta persists', async () => {
    const root = tmpRoot()
    const s = await WorkspaceStore.create(root, 'W')
    const r = await s.open()
    await s.saveMeta({ ...r.meta, name: 'Renamed', archived: ['x'] })
    const r2 = await new WorkspaceStore(root).open()
    expect(r2.meta.name).toBe('Renamed')
    expect(r2.meta.archived).toEqual(['x'])
  })

  it('deleteBoardFile removes the board but keeps a copy under snapshots', async () => {
    const root = tmpRoot()
    const s = await WorkspaceStore.create(root, 'W')
    const b = createBoard('Gone', null)
    await s.saveBoard(b)
    await s.deleteBoardFile(b.id)
    expect(existsSync(join(root, 'boards', b.id + '.json'))).toBe(false)
    const kept = readdirSync(join(root, 'snapshots', b.id))
    expect(kept.some((f) => f.startsWith('deleted-'))).toBe(true)
  })
})

describe('WorkspaceStore safety', () => {
  it('create refuses to overwrite an existing workspace', async () => {
    const root = tmpRoot()
    await WorkspaceStore.create(root, 'First')
    await expect(WorkspaceStore.create(root, 'Second')).rejects.toThrow(/already has a workspace/)
    const r = await new WorkspaceStore(root).open()
    expect(r.meta.name).toBe('First')
  })

  it('falls back to an older snapshot when the newest is unreadable', async () => {
    const root = tmpRoot()
    const s = await WorkspaceStore.create(root, 'W')
    const b = createBoard('Good old', null)
    await s.saveBoard(b)
    await s.snapshots.maybeSnapshot(b, true)
    const later = { ...b, title: 'Newer' }
    await s.snapshots.maybeSnapshot(later, true)
    const [newest] = await s.snapshots.list(b.id)
    writeFileSync(join(root, 'snapshots', b.id, newest.file), 'not gzip', 'utf8')
    writeFileSync(join(root, 'boards', b.id + '.json'), '{ broken', 'utf8')
    const r = await new WorkspaceStore(root).open()
    expect(r.boards.find((x) => x.id === b.id)!.title).toBe('Good old')
    expect(r.recovered[0].from).toBe('snapshot')
  })

  it('an empty recovered board stays in the tree under the root', async () => {
    const root = tmpRoot()
    await WorkspaceStore.create(root, 'W')
    writeFileSync(join(root, 'boards', 'qqqqqqqqqqqq.json'), 'garbage', 'utf8')
    const r = await new WorkspaceStore(root).open()
    expect(r.boards.find((x) => x.id === 'qqqqqqqqqqqq')!.parentBoardId).toBe(r.meta.rootBoardId)
  })
})
