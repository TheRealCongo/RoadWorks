import { describe, expect, it } from 'vitest'
import { produce } from 'immer'
import { createBoard, type Board, type NodeRecord } from '../../../src/shared/model'
import { NODE_DEFAULTS, NODE_SIZES } from '../../../src/shared/nodeDefaults'
import { AgentError, addNodes, arrangeOp, createFrame, updateNodes, type OpsContext } from '../../../src/shared/agent/ops'
import { handleMcp, type McpHost, type ToolResult } from '../../../src/shared/agent/mcpProtocol'
import { TOOLS } from '../../../src/shared/agent/tools'
import { applyOp, emptyRoadmap, type RoadmapDoc } from '../../../src/shared/roadmap/model'
import { runRoadmapTool, type RoadmapToolApi } from '../../../src/shared/roadmap/tools'

/** Agent tools tell the caller when they cannot do what was asked; none of them quietly does less. */

let ids = 0
const ctx: OpsContext = {
  author: { id: 'agent:test', name: 'Agent', color: '#d97757', kind: 'agent' },
  newId: () => 'id' + ++ids,
  now: () => '2026-10-14T00:00:00.000Z',
  createData: (t) => (t in NODE_DEFAULTS ? (NODE_DEFAULTS as Record<string, () => unknown>)[t]() : null),
  defaultSize: (t) => (NODE_SIZES as Record<string, { w: number; h: number }>)[t] ?? null,
  dataVersion: () => 1,
  textOf: (nd: NodeRecord) => {
    const d = nd.data as any
    return d.text ?? d.title ?? ''
  },
  tasksOf: () => []
}
const edit = (b: Board, fn: (d: Board) => void): Board => produce(b, fn)

describe('arguments no tool takes', () => {
  const seen: { name: string; args: Record<string, unknown> }[] = []
  const host: McpHost<{ client: string }> = {
    serverInfo: { name: 'planboard', version: '0.0.0' },
    instructions: '',
    tools: () => TOOLS,
    call: async (name, args): Promise<ToolResult> => {
      seen.push({ name, args })
      return { content: [{ type: 'text', text: 'done' }] }
    }
  }
  const call = async (name: string, args: Record<string, unknown>): Promise<any> =>
    ((await handleMcp({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }, host, { client: 'x' })).body as any).result

  it('every tool closes its argument list, so the check below covers all of them', () => {
    for (const t of TOOLS) expect(t.inputSchema.additionalProperties, t.name).toBe(false)
  })

  it('are refused with the names the tool does take, and nothing runs', async () => {
    seen.length = 0
    const r = await call('add_card', { phase: 'p1', title: 'Fix it', detail: 'a misspelt field' })
    expect(r.isError).toBe(true)
    expect(r.content[0].text).toMatch(/Unknown argument "detail"/)
    expect(r.content[0].text).toMatch(/details/)
    expect(seen).toEqual([])
    const two = await call('read_board', { board: 'b1', detail: 'full', depth: 3 })
    expect(two.content[0].text).toMatch(/Unknown arguments "board", "depth"/)
    expect(seen).toEqual([])
  })

  it('still run when every argument is one the tool takes', async () => {
    seen.length = 0
    const r = await call('add_card', { phase: 'p1', title: 'Fix it', details: 'ok' })
    expect(r.isError).toBeUndefined()
    expect(seen).toEqual([{ name: 'add_card', args: { phase: 'p1', title: 'Fix it', details: 'ok' } }])
  })
})

describe('roadmap tools never cut text', () => {
  function api(): RoadmapToolApi & { doc: RoadmapDoc } {
    let n = 0
    const a = {
      doc: emptyRoadmap('2026-10-14T00:00:00.000Z'),
      read: () => a.doc,
      async apply(op, kind, id, data) {
        const r = applyOp(a.doc, op, kind, id, data, { now: '2026-10-14T00:00:00.000Z', newId: (k) => `${k[0]}${++n}` })
        a.doc = r.doc
        return r.id
      }
    } as RoadmapToolApi & { doc: RoadmapDoc }
    return a
  }
  const run = async (a: RoadmapToolApi, name: string, args: Record<string, unknown>): Promise<any> => JSON.parse(await runRoadmapTool(name, args, a))

  async function seeded(): Promise<{ a: ReturnType<typeof api>; phase: string; card: string }> {
    const a = api()
    await run(a, 'add_folder', { name: 'Tools' })
    await run(a, 'add_project', { name: 'Grid', label: 'GRID' })
    const phase = (await run(a, 'add_phase', { project: 'grid', name: 'Now' })).phase.id
    const card = (await run(a, 'add_card', { phase, title: 'Crash on load', details: 'short', proof: 'ok' })).card.id
    return { a, phase, card }
  }

  it('keeps a card whose text is exactly as long as allowed, and refuses one character more', async () => {
    const { a, phase, card } = await seeded()
    const full = await run(a, 'add_card', { phase, title: 't'.repeat(120), details: 'd'.repeat(500), proof: 'p'.repeat(60), chips: ['c'.repeat(40)] })
    expect(full.card.title).toHaveLength(120)
    expect(full.card.details).toHaveLength(500)
    expect(full.card.proof).toHaveLength(60)
    const before = Object.keys(a.doc.items).length
    await expect(run(a, 'add_card', { phase, title: 'x', details: 'd'.repeat(501) })).rejects.toThrow(/details is 501 characters; the most is 500/)
    await expect(run(a, 'add_card', { phase, title: 'x', proof: 'p'.repeat(61) })).rejects.toThrow(/proof is 61 characters; the most is 60/)
    await expect(run(a, 'add_card', { phase, title: 't'.repeat(121) })).rejects.toThrow(/title is 121 characters; the most is 120/)
    await expect(run(a, 'add_card', { phase, title: 'x', chips: ['c'.repeat(41)] })).rejects.toThrow(/chip is 41 characters; the most is 40/)
    expect(Object.keys(a.doc.items)).toHaveLength(before)
    await expect(run(a, 'update_card', { card, details: 'd'.repeat(501) })).rejects.toThrow(/details is 501 characters/)
    expect(a.doc.items[card].d).toBe('short')
  })

  it('does not drop chips past the twentieth', async () => {
    const { a, phase } = await seeded()
    const chips = Array.from({ length: 21 }, (_, i) => `chip ${i}`)
    await expect(run(a, 'add_card', { phase, title: 'x', chips })).rejects.toThrow(/at most 20 chips/)
  })

  it('refuses an unknown status and creates nothing', async () => {
    const { a, phase } = await seeded()
    const before = Object.keys(a.doc.items).length
    await expect(run(a, 'add_card', { phase, title: 'x', status: 'finished' })).rejects.toThrow(/Status must be one of/)
    expect(Object.keys(a.doc.items)).toHaveLength(before)
  })

  it('applies the same limits to phases, folders, projects and the roadmap title', async () => {
    const { a, phase } = await seeded()
    await expect(run(a, 'update_phase', { phase, note: 'n'.repeat(121) })).rejects.toThrow(/note is 121 characters; the most is 120/)
    await expect(run(a, 'add_phase', { project: 'grid', name: 'n'.repeat(61) })).rejects.toThrow(/name is 61 characters; the most is 60/)
    await expect(run(a, 'add_folder', { name: 'f'.repeat(41) })).rejects.toThrow(/name is 41 characters; the most is 40/)
    await expect(run(a, 'update_project', { project: 'grid', label: 'ABCDEFGHI' })).rejects.toThrow(/label is 9 characters; the most is 8/)
    await expect(run(a, 'update_project', { project: 'grid', description: 'd'.repeat(601) })).rejects.toThrow(/description is 601 characters; the most is 600/)
    await expect(run(a, 'rename_roadmap', { title: 't'.repeat(61) })).rejects.toThrow(/title is 61 characters; the most is 60/)
  })
})

describe('find_cards', () => {
  it('says when it shows only the first 50 of more', async () => {
    let n = 0
    const a = { doc: emptyRoadmap('2026-10-14T00:00:00.000Z') } as { doc: RoadmapDoc }
    const api: RoadmapToolApi = {
      read: () => a.doc,
      async apply(op, kind, id, data) {
        const r = applyOp(a.doc, op, kind, id, data, { now: '2026-10-14T00:00:00.000Z', newId: (k) => `${k[0]}${++n}` })
        a.doc = r.doc
        return r.id
      }
    }
    const run = async (name: string, args: Record<string, unknown>): Promise<any> => JSON.parse(await runRoadmapTool(name, args, api))
    await run('add_folder', { name: 'Alex' })
    await run('add_project', { name: 'Grid', label: 'GRID' })
    const phase = (await run('add_phase', { project: 'grid', name: 'Now' })).phase.id
    for (let i = 0; i < 53; i++) await run('add_card', { phase, title: `Bug ${i}` })
    const r = await run('find_cards', { query: 'bug' })
    expect(r.cards).toHaveLength(50)
    expect(r.total).toBe(53)
    expect(r.note).toMatch(/first 50 of 53/)
    const few = await run('find_cards', { query: 'bug 1' })
    expect(few.count).toBe(few.cards.length)
    expect(few.total).toBeUndefined()
    expect(few.note).toBeUndefined()
  })
})

describe('board tools name what they cannot find', () => {
  const board = (): Board =>
    edit(createBoard('Ops', null, 'B'), (d) => {
      addNodes(d, [{ type: 'sticky', text: 'a', x: 0, y: 0 }, { type: 'sticky', text: 'b', x: 600, y: 0 }], ctx)
    })

  it('arrange with an id that is not on the board refuses, instead of arranging the whole board', () => {
    const b = board()
    const before = b.nodes.map((n) => [n.x, n.y])
    expect(() => edit(b, (d) => { arrangeOp(d, { ids: ['no-such-card'], mode: 'column' }, ctx) })).toThrow(/No node with id "no-such-card"/)
    expect(() => edit(b, (d) => { arrangeOp(d, { ids: [b.nodes[0].id, 'no-such-card'], mode: 'column' }, ctx) })).toThrow(/No node with id "no-such-card"/)
    expect(b.nodes.map((n) => [n.x, n.y])).toEqual(before)
  })

  it('create_frame with an id that is not on the board refuses, instead of an empty frame', () => {
    const b = board()
    expect(() => edit(b, (d) => { createFrame(d, { title: 'Pair', ids: [b.nodes[0].id, 'no-such-card'] }, ctx) })).toThrow(/No node with id "no-such-card"/)
  })

  it('a parent_ref nothing in the call defines refuses, instead of placing the card on the board', () => {
    const b = createBoard('X', null)
    expect(() => edit(b, (d) => { addNodes(d, [{ type: 'sticky', text: 'a', parent_ref: 'later' }, { type: 'frame', text: 'F', ref: 'later' }], ctx) })).toThrow(/No frame with ref "later"/)
  })

  it('a colour that is not #rgb or #rrggbb refuses, instead of being dropped', () => {
    const b = board()
    expect(() => edit(b, (d) => { addNodes(d, [{ type: 'sticky', text: 'c', color: 'red' }], ctx) })).toThrow(/colour "red"/)
    expect(() => edit(b, (d) => { updateNodes(d, [{ id: b.nodes[0].id, color: 'red' }], ctx) })).toThrow(AgentError)
    expect(() => edit(b, (d) => { updateNodes(d, [{ id: b.nodes[0].id, color: '#e5605a' }], ctx) })).not.toThrow()
  })
})
