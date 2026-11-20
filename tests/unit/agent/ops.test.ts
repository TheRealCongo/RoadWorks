import { describe, it, expect } from 'vitest'
import { produce } from 'immer'
import { createBoard, type Board, type NodeRecord } from '../../../src/shared/model'
import { NODE_DEFAULTS, NODE_SIZES } from '../../../src/shared/nodeDefaults'
import { AgentError, addNodes, arrangeOp, comment, connect, contentBounds, createFrame, dataWithText, deleteItems, draw, linkedBoards, resolve, summarizeBoard, titleNode, updateNodes, type OpsContext } from '../../../src/shared/agent/ops'
import { TOOLS } from '../../../src/shared/agent/tools'

let n = 0
const ctx: OpsContext = {
  author: { id: 'agent:claude', name: 'Claude', color: '#d97757', kind: 'agent' },
  newId: () => 'id' + ++n,
  now: () => '2026-10-14T00:00:00.000Z',
  createData: (t) => (t in NODE_DEFAULTS ? (NODE_DEFAULTS as Record<string, () => unknown>)[t]() : null),
  defaultSize: (t) => (NODE_SIZES as Record<string, { w: number; h: number }>)[t] ?? null,
  dataVersion: () => 1,
  textOf: (nd: NodeRecord) => {
    const d = nd.data as any
    return d.text ?? d.title ?? (d.doc ? JSON.stringify(d.doc).match(/"text":"([^"]*)"/)?.[1] ?? '' : '')
  },
  tasksOf: (nd: NodeRecord) => ((nd.data as any).items ?? [])
}

const edit = (b: Board, fn: (d: Board) => void): Board => produce(b, fn)

describe('agent ops', () => {
  it('adds nodes from text, placing them right of existing content', () => {
    let b = createBoard('Ops', null, 'B')
    b = edit(b, (d) => { d.nodes.push({ id: 'old', type: 'sticky', x: 0, y: 0, w: 200, h: 200, z: 1, data: { text: 'x' }, dataVersion: 1 }) })
    let created: { id: string; ref?: string }[] = []
    b = edit(b, (d) => {
      created = addNodes(d, [
        { type: 'note', text: '# Plan\n- step one\n- step two', ref: 'plan' },
        { type: 'todo', text: '# Prep\n[ ] fuel\n[x] ammo' },
        { type: 'sticky', text: 'hello', x: 50, y: 900, color: '#e5605a' }
      ], ctx)
    })
    expect(created.map((c) => c.ref)).toEqual(['plan', undefined, undefined])
    const note = b.nodes.find((x) => x.id === created[0].id)!
    expect(note.x).toBe(280)
    expect((note.data as any).doc.content[0].type).toBe('heading')
    const todo = b.nodes.find((x) => x.id === created[1].id)!
    expect(todo.y).toBeGreaterThan(note.y)
    expect((todo.data as any).title).toBe('Prep')
    expect((todo.data as any).items.map((i: any) => [i.text, i.done])).toEqual([['fuel', false], ['ammo', true]])
    expect(b.nodes.at(-1)).toMatchObject({ x: 50, y: 900, color: '#e5605a' })
  })

  it('rejects unknown types and missing parents with a clear error', () => {
    const b = createBoard('X', null)
    expect(() => edit(b, (d) => { addNodes(d, [{ type: 'hologram' }], ctx) })).toThrow(AgentError)
    expect(() => edit(b, (d) => { addNodes(d, [{ type: 'note', parent_id: 'nope' }], ctx) })).toThrow(/No frame/)
  })

  it('puts nodes into a frame made in the same call', () => {
    const b = edit(createBoard('X', null), (d) => {
      addNodes(d, [{ type: 'frame', text: 'Phase 1', ref: 'f' }, { type: 'sticky', text: 'a', parent_ref: 'f' }], ctx)
    })
    const f = b.nodes.find((x) => x.type === 'frame')!
    expect(b.nodes.find((x) => x.type === 'sticky')!.parentId).toBe(f.id)
    expect(b.frameOrder).toContain(f.id)
  })

  it('updates text, data and position, and reports bad ids', () => {
    let b = edit(createBoard('X', null), (d) => { addNodes(d, [{ type: 'kanban', ref: 'k' }], ctx) })
    const id = b.nodes[0].id
    b = edit(b, (d) => { updateNodes(d, [{ id, x: 10, text: '## Backlog\n- one\n## Done\n- [x] two' }], ctx) })
    expect(b.nodes[0].x).toBe(10)
    expect((b.nodes[0].data as any).columns.map((c: any) => [c.title, c.cards.length, c.doneColumn])).toEqual([['Backlog', 1, false], ['Done', 1, true]])
    expect(() => edit(b, (d) => { updateNodes(d, [{ id: 'ghost', x: 1 }], ctx) })).toThrow(/No node/)
  })

  it('deletes nodes, moving children out and keeping their threads', () => {
    let b = edit(createBoard('X', null), (d) => {
      const [f] = addNodes(d, [{ type: 'frame', text: 'F', x: 100, y: 100, ref: 'f' }, { type: 'sticky', text: 'c', parent_ref: 'f', x: 10, y: 20 }], ctx)
      comment(d, { text: 'look', node_id: f.id }, ctx)
    })
    const frame = b.nodes.find((x) => x.type === 'frame')!
    b = edit(b, (d) => { deleteItems(d, [frame.id]) })
    const child = b.nodes.find((x) => x.type === 'sticky')!
    expect(child.parentId).toBeUndefined()
    expect([child.x, child.y]).toEqual([110, 120])
    expect(b.threads[0].anchor.nodeId).toBeUndefined()
    let r: ReturnType<typeof deleteItems> | null = null
    edit(b, (d) => { r = deleteItems(d, ['nope']) })
    expect(r!.missing).toEqual(['nope'])
  })

  it('connects, draws, frames, comments and resolves', () => {
    let ids: string[] = []
    let b = edit(createBoard('X', null), (d) => {
      ids = addNodes(d, [{ type: 'sticky', text: 'a', x: 0, y: 0 }, { type: 'sticky', text: 'b', x: 400, y: 0 }], ctx).map((c) => c.id)
      connect(d, [{ from: ids[0], to: ids[1], label: 'then', line: 'dashed' }], ctx)
      draw(d, [
        { kind: 'star', x: 0, y: 300, w: 100, h: 100, fill: '#f2c14e', rotation: 90 },
        { kind: 'arrow', points: [[0, 0], [100, 100]], arrow_start: true },
        { kind: 'text', x: 10, y: 10, text: 'Objective', font_size: 28 }
      ], ctx)
      createFrame(d, { title: 'Pair', ids }, ctx)
      const c = comment(d, { text: 'ok?', x: 5, y: 5 }, ctx)
      resolve(d, c.thread_id, ctx)
    })
    expect(b.edges[0]).toMatchObject({ label: 'then', style: { line: 'dashed', arrow: 'end' } })
    expect(b.strokes.map((s) => s.kind)).toEqual(['star', 'arrow', 'text'])
    expect(b.strokes[0].rotation).toBeCloseTo(Math.PI / 2)
    expect(b.strokes[2]).toMatchObject({ text: 'Objective', fontSize: 28 })
    const frame = b.nodes.find((x) => x.type === 'frame')!
    expect(b.nodes.filter((x) => x.parentId === frame.id)).toHaveLength(2)
    expect(b.threads[0].resolved).toBe(true)
    expect(b.threads[0].comments[0].author.kind).toBe('agent')
    expect(() => edit(b, (d) => { draw(d, [{ kind: 'rect' }], ctx) })).toThrow(/needs x, y, w and h/)
    expect(() => edit(b, (d) => { connect(d, [{ from: ids[0], to: 'ghost' }], ctx) })).toThrow(/No node/)
  })

  it('arranges a frame\'s children and grows the frame', () => {
    let b = edit(createBoard('X', null), (d) => {
      addNodes(d, [{ type: 'frame', text: 'Bin', x: 0, y: 0, w: 300, h: 200, ref: 'f' }, ...Array.from({ length: 4 }, (_, i) => ({ type: 'sticky', text: 's' + i, parent_ref: 'f', x: i * 13, y: i * 7 }))], ctx)
    })
    const f = b.nodes.find((x) => x.type === 'frame')!
    b = edit(b, (d) => { arrangeOp(d, { frame_id: f.id, mode: 'grid' }, ctx) })
    const kids = b.nodes.filter((x) => x.parentId === f.id)
    expect(new Set(kids.map((k) => k.y)).size).toBeLessThanOrEqual(2)
    expect(Math.min(...kids.map((k) => k.x))).toBe(24)
    expect(b.nodes.find((x) => x.id === f.id)!.w).toBeGreaterThan(300)
  })

  it('summarises boards compactly', () => {
    const b = edit(createBoard('Sum', null), (d) => { addNodes(d, [{ type: 'todo', text: '[ ] a' }], ctx) })
    const s = summarizeBoard(b, ctx) as any
    expect(s.title).toBe('Sum')
    expect(s.nodes[0].tasks[0]).toMatchObject({ text: 'a', done: false })
    expect(s.nodes[0].data).toBeUndefined()
    expect((summarizeBoard(b, ctx, 'full') as any).nodes[0].data.items).toHaveLength(1)
  })

  it('reports a pen tap as the dot it draws, not a 0 x 0 box, and counts it in the bounds', () => {
    let b = createBoard('Dots', null, 'B')
    b = edit(b, (d) => {
      d.strokes.push({ id: 'dot', kind: 'pen', points: [[100, 50, 0.5]], color: '#fff', size: 6, opacity: 1 })
      d.strokes.push({ id: 'hl', kind: 'highlighter', points: [[0, 0, 0.5], [10, 0, 0.5]], color: '#ff0', size: 4, opacity: 1 })
    })
    const s = summarizeBoard(b, ctx) as any
    expect(s.strokes[0]).toMatchObject({ id: 'dot', kind: 'pen', points: 1, size: 6, color: '#fff', bounds: { x: 97, y: 47, w: 6, h: 6 } })
    expect(s.strokes[1].bounds).toEqual({ x: -6, y: -6, w: 22, h: 12 })
    expect(contentBounds(b)).toEqual({ x: -6, y: -6, w: 109, h: 59 })
    let r: ReturnType<typeof deleteItems> | undefined
    b = edit(b, (d) => { r = deleteItems(d, ['dot', 'nope']) })
    expect(r).toMatchObject({ strokes: 1, missing: ['nope'] })
    expect(b.strokes.map((x) => x.id)).toEqual(['hl'])
  })

  it('maps text into each type naturally', () => {
    expect(dataWithText('code', {}, 'int x;', ctx)).toEqual({ code: 'int x;' })
    expect(dataWithText('link', {}, ' https://x.y ', ctx)).toEqual({ url: 'https://x.y' })
    expect(dataWithText('icon', { labelPos: 'none' }, 'HQ', ctx)).toEqual({ labelPos: 'below', label: 'HQ' })
  })

  it('gives a render the boards its board links open (and their children), without their content', () => {
    const node = (id: string, type: string, data: unknown, extra: Partial<NodeRecord> = {}): NodeRecord => ({ id, type, x: 0, y: 0, w: 200, h: 100, z: 1, data, dataVersion: 1, ...extra })
    const root = edit(createBoard('Root', null, 'root'), (d) => {
      d.nodes.push(node('p1', 'board', { boardId: 'cdl' }), node('p2', 'board', { boardId: 'gone' }), node('p3', 'board', { boardId: '' }), node('s', 'sticky', { text: 'x' }))
    })
    const cdl = edit(createBoard('CDL', 'root', 'cdl'), (d) => {
      d.nodes.push(node('n1', 'note', { doc: { type: 'doc' } }, { color: '#e5605a' }), node('n2', 'sticky', { text: 'big' }))
      d.strokes.push({ id: 's1', kind: 'pen', points: [[0, 0]], color: '#fff', size: 4 } as any)
    })
    const boards = { root, cdl, bugs: createBoard('Bugs', 'cdl', 'bugs'), dev: createBoard('Dev', 'cdl', 'dev'), other: createBoard('Other', 'root', 'other'), deep: createBoard('Deep', 'bugs', 'deep') }
    const linked = linkedBoards(root, boards)
    expect(linked.map((b) => b.id).sort()).toEqual(['bugs', 'cdl', 'dev'])
    const c = linked.find((b) => b.id === 'cdl')!
    expect(c).toMatchObject({ title: 'CDL', parentBoardId: 'root', edges: [], strokes: [], threads: [] })
    expect(c.nodes.map((x) => [x.id, x.color, x.data])).toEqual([['n1', '#e5605a', {}], ['n2', undefined, {}]])
    expect(boards.cdl.nodes[0].data).toEqual({ doc: { type: 'doc' } })
    expect(linkedBoards(boards.other, boards)).toEqual([])
  })

  it("finds a board's title node: the biggest heading, topmost first", () => {
    const t = (id: string, size: number, x: number, y: number, parentId?: string): NodeRecord => ({ id, type: 'title', x, y, w: 400, h: 72, z: 1, parentId, data: { text: id, size, align: 'left' }, dataVersion: 1 })
    const opord = edit(createBoard('OPORD', null), (d) => {
      d.nodes.push({ id: 'f', type: 'frame', x: 0, y: -400, w: 600, h: 600, z: 0, data: { title: 'Situation' }, dataVersion: 1 }, t('sub', 3, 20, 20, 'f'), t('main', 1, 0, -140), t('lower', 1, 0, 300))
    })
    expect(titleNode(opord)?.id).toBe('main')
    expect(titleNode(createBoard('Empty', null))).toBeUndefined()
  })

  it('every tool has a JSON schema and a unique name', () => {
    expect(new Set(TOOLS.map((t) => t.name)).size).toBe(TOOLS.length)
    for (const t of TOOLS) expect(t.inputSchema.type).toBe('object')
  })
})
