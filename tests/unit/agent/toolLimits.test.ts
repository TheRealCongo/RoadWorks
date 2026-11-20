import { describe, expect, it } from 'vitest'
import { produce } from 'immer'
import { createBoard, type Board, type NodeRecord } from '../../../src/shared/model'
import { NODE_DEFAULTS, NODE_SIZES } from '../../../src/shared/nodeDefaults'
import { AgentError, LIBRARY_LIMIT, MIN_NODE_SIZE, SEARCH_LIMIT, listLimit, updateNodes, type OpsContext } from '../../../src/shared/agent/ops'
import { TOOLS } from '../../../src/shared/agent/tools'
import { LIMITS } from '../../../src/shared/roadmap/model'

/** Agent tools say what they accept, and refuse what is over it instead of quietly using less. */

const ctx: OpsContext = {
  author: { id: 'agent:test', name: 'Agent', color: '#d97757', kind: 'agent' },
  newId: () => 'id',
  now: () => '2026-10-14T00:00:00.000Z',
  createData: (t) => (t in NODE_DEFAULTS ? (NODE_DEFAULTS as Record<string, () => unknown>)[t]() : null),
  defaultSize: (t) => (NODE_SIZES as Record<string, { w: number; h: number }>)[t] ?? null,
  dataVersion: () => 1,
  textOf: (nd: NodeRecord) => (nd.data as any).text ?? '',
  tasksOf: () => []
}

describe('list limits', () => {
  it('use the default when no limit is given', () => {
    expect(listLimit('search', undefined, SEARCH_LIMIT)).toBe(30)
    expect(listLimit('search', null, SEARCH_LIMIT)).toBe(30)
    expect(listLimit('search_library', undefined, LIBRARY_LIMIT)).toBe(20)
  })

  it('accept every whole number up to the most', () => {
    expect(listLimit('search', 1, SEARCH_LIMIT)).toBe(1)
    expect(listLimit('search', 100, SEARCH_LIMIT)).toBe(100)
    expect(listLimit('search_library', 60, LIBRARY_LIMIT)).toBe(60)
  })

  it('refuse a limit over the most, naming the most, instead of answering fewer results', () => {
    expect(() => listLimit('search', 101, SEARCH_LIMIT)).toThrow(AgentError)
    expect(() => listLimit('search', 500, SEARCH_LIMIT)).toThrow(/limit is 500; the most is 100/)
    expect(() => listLimit('search_library', 61, LIBRARY_LIMIT)).toThrow(/limit is 61; the most is 60/)
    expect(() => listLimit('search_library', 61, LIBRARY_LIMIT)).toThrow(/search_library/)
  })

  it('refuse a limit that is not a whole number from 1, instead of using the default', () => {
    for (const bad of [0, -3, 2.5, 'ten', '20', NaN, Infinity, true, {}]) {
      expect(() => listLimit('search', bad, SEARCH_LIMIT), String(bad)).toThrow(/limit must be a whole number from 1 to 100/)
    }
  })
})

describe('update_nodes sizes', () => {
  const board = (): Board => {
    const b = createBoard('Board', null, 'b1')
    b.nodes.push({ id: 'n1', type: 'sticky', x: 10, y: 20, w: 200, h: 120, z: 1, data: { text: 'hi' }, dataVersion: 1 })
    return b
  }
  const run = (updates: unknown[]): Board => produce(board(), (d) => void updateNodes(d, updates as any, ctx))

  it('resizes to any size from the smallest up', () => {
    const b = run([{ id: 'n1', w: MIN_NODE_SIZE, h: 300 }])
    expect(b.nodes[0].w).toBe(MIN_NODE_SIZE)
    expect(b.nodes[0].h).toBe(300)
  })

  it('refuses a w or h under the smallest, naming it, instead of keeping the old size', () => {
    expect(() => run([{ id: 'n1', w: 4 }])).toThrow(AgentError)
    expect(() => run([{ id: 'n1', w: 4 }])).toThrow(/w is 4; the smallest is 5/)
    expect(() => run([{ id: 'n1', h: 0 }])).toThrow(/h is 0; the smallest is 5/)
    expect(() => run([{ id: 'n1', h: -20 }])).toThrow(/the smallest is 5/)
    expect(() => run([{ id: 'n1', w: 4.2 }])).toThrow(/the smallest is 5/)
  })

  it('refuses a w or h that is not a number, instead of ignoring it', () => {
    expect(() => run([{ id: 'n1', w: '300' }])).toThrow(/w must be a number/)
    expect(() => run([{ id: 'n1', h: null }])).toThrow(/h must be a number/)
    expect(() => run([{ id: 'n1', w: Infinity }])).toThrow(/w must be a number/)
  })

  it('changes nothing when any update in the call is refused', () => {
    const before = board()
    const draft = structuredClone(before)
    expect(() => updateNodes(draft, [{ id: 'n1', x: 99, w: 300 }, { id: 'n1', h: 2 }], ctx)).toThrow(/the smallest is 5/)
    expect(draft).toEqual(before)
  })
})

describe('tool descriptions state each limit', () => {
  const param = (tool: string, key: string): string => {
    const t = TOOLS.find((x) => x.name === tool)
    if (!t) throw new Error('no tool ' + tool)
    const p = ((t.inputSchema as any).properties ?? {})[key]
    if (!p) throw new Error(`${tool} has no ${key}`)
    return String(p.description ?? '')
  }
  const tool = (name: string): string => TOOLS.find((x) => x.name === name)!.description

  it('search and search_library name the most for limit and its default', () => {
    expect(param('search', 'limit')).toMatch(new RegExp(`most ${SEARCH_LIMIT.max}\\b`))
    expect(param('search', 'limit')).toMatch(new RegExp(`default ${SEARCH_LIMIT.fallback}\\b`))
    expect(param('search_library', 'limit')).toMatch(new RegExp(`most ${LIBRARY_LIMIT.max}\\b`))
    expect(param('search_library', 'limit')).toMatch(new RegExp(`default ${LIBRARY_LIMIT.fallback}\\b`))
  })

  it('update_nodes names the smallest w and h', () => {
    const items = ((TOOLS.find((x) => x.name === 'update_nodes')!.inputSchema as any).properties.updates.items.properties) as Record<string, { description?: string }>
    expect(items.w.description).toMatch(new RegExp(`smallest ${MIN_NODE_SIZE}\\b`))
    expect(items.h.description).toMatch(new RegExp(`smallest ${MIN_NODE_SIZE}\\b`))
  })

  it('card tools name the most characters for title, details and proof, and the chip limits', () => {
    for (const name of ['add_card', 'update_card']) {
      expect(param(name, 'title'), `${name} title`).toMatch(new RegExp(`most ${LIMITS.cardTitle}\\b`))
      expect(param(name, 'details'), `${name} details`).toMatch(new RegExp(`most ${LIMITS.details}\\b`))
      expect(param(name, 'proof'), `${name} proof`).toMatch(new RegExp(`most ${LIMITS.proof}\\b`))
      expect(param(name, 'chips'), `${name} chips`).toMatch(new RegExp(`most ${LIMITS.chips}\\b`))
      expect(param(name, 'chips'), `${name} chips`).toMatch(new RegExp(`most ${LIMITS.chip} characters`))
    }
  })

  it('phase, folder, project and roadmap tools name the most for each text', () => {
    const rows: [string, string, number][] = [
      ['add_phase', 'name', LIMITS.phaseName],
      ['add_phase', 'when', LIMITS.when],
      ['add_phase', 'note', LIMITS.phaseNote],
      ['update_phase', 'name', LIMITS.phaseName],
      ['update_phase', 'when', LIMITS.when],
      ['update_phase', 'note', LIMITS.phaseNote],
      ['add_folder', 'name', LIMITS.folderName],
      ['update_folder', 'name', LIMITS.folderName],
      ['add_project', 'name', LIMITS.projectName],
      ['add_project', 'label', LIMITS.label],
      ['add_project', 'description', LIMITS.description],
      ['update_project', 'name', LIMITS.projectName],
      ['update_project', 'label', LIMITS.label],
      ['update_project', 'description', LIMITS.description],
      ['rename_roadmap', 'title', LIMITS.roadmapTitle]
    ]
    for (const [name, key, most] of rows) expect(param(name, key), `${name} ${key}`).toMatch(new RegExp(`most ${most}\\b`))
  })

  it('find_cards says it shows at most 50 cards', () => {
    expect(tool('find_cards')).toMatch(/at most 50\b/)
  })

  it('the tools that refuse over-limit text say so, so an agent shortens it before calling', () => {
    for (const name of ['add_card', 'update_card', 'add_phase', 'update_phase', 'add_folder', 'update_folder', 'add_project', 'update_project', 'rename_roadmap']) {
      expect(tool(name), name).toMatch(/Text over its limit is refused/)
    }
  })
})
