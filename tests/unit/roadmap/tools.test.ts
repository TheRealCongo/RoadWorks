import { describe, expect, it } from 'vitest'
import { applyOp, emptyRoadmap, type RoadmapDoc } from '../../../src/shared/roadmap/model'
import { ROADMAP_TOOLS, runRoadmapTool, type RoadmapToolApi } from '../../../src/shared/roadmap/tools'
import { TOOLS, TOOL_BY_NAME } from '../../../src/shared/agent/tools'

function memoryApi(): RoadmapToolApi & { doc: RoadmapDoc } {
  let n = 0
  const api = {
    doc: emptyRoadmap('2026-10-14T00:00:00.000Z'),
    read: () => api.doc,
    async apply(op, kind, id, data) {
      const r = applyOp(api.doc, op, kind, id, data, { now: '2026-10-14T00:00:00.000Z', newId: (k) => `${k[0]}${++n}` })
      api.doc = r.doc
      return r.id
    }
  } as RoadmapToolApi & { doc: RoadmapDoc }
  return api
}

const run = async (api: RoadmapToolApi, name: string, args: Record<string, unknown> = {}): Promise<any> => {
  const t = await runRoadmapTool(name, args, api)
  try {
    return JSON.parse(t)
  } catch {
    return t
  }
}

describe('roadmap agent tools', () => {
  it('are served next to the board tools with unique names', () => {
    for (const t of ROADMAP_TOOLS) expect(TOOL_BY_NAME.get(t.name)).toBe(t)
    expect(new Set(TOOLS.map((t) => t.name)).size).toBe(TOOLS.length)
    expect(ROADMAP_TOOLS.filter((t) => t.write).map((t) => t.name)).not.toContain('get_roadmap')
  })

  it('builds a roadmap the way an agent would', async () => {
    const api = memoryApi()
    expect((await run(api, 'get_roadmap')).hint).toMatch(/add_folder/)
    expect((await run(api, 'add_folder', { name: 'Tools' })).folder.id).toBe('tools')
    const p = await run(api, 'add_project', { name: 'Tactical Graphics', label: 'CTG' })
    expect(p.project).toMatchObject({ id: 'ctg', folder: 'tools' })
    expect('open' in p.project).toBe(false)
    const ph = await run(api, 'add_phase', { project: 'ctg', name: 'Test', side: 'plan', when: 'Next' })
    const card = await run(api, 'add_card', { phase: ph.phase.id, title: 'Physical controller', status: 'test', proof: 'Pad pending', chips: ['live'] })
    expect(card.card).toMatchObject({ title: 'Physical controller', status: 'test', proof: 'Pad pending', chips: ['live'] })
    expect((await run(api, 'update_card', { card: card.card.id, status: 'done' })).card.status).toBe('done')
    const found = await run(api, 'find_cards', { query: 'controller', status: 'done' })
    expect(found.count).toBe(1)
    const full = await run(api, 'get_roadmap', { project: 'ctg' })
    expect(full.phases[0].cards[0].id).toBe(card.card.id)
    const overview = await run(api, 'get_roadmap')
    expect(overview.folders[0].projects[0].cards.done).toBe(1)
    expect('teamProjects' in overview).toBe(false)
    expect(await run(api, 'rename_roadmap', { title: 'My Mods' })).toBe('Roadmap renamed.')
    expect(api.doc.title).toBe('My Mods')
  })

  it('cannot share a project or point it at a folder', async () => {
    const api = memoryApi()
    await run(api, 'add_folder', { name: 'Tools' })
    await run(api, 'add_project', { name: 'X', label: 'X' })
    await run(api, 'update_project', { project: 'x', open: true, folder: 'tools' } as Record<string, unknown>)
    expect((api.doc.projects.x as { open?: unknown }).open).toBeUndefined()
    expect(api.doc.projects.x.folder).toBeUndefined()
  })

  it('stores a repo and a linked board on your own projects', async () => {
    const api = memoryApi()
    await run(api, 'add_folder', { name: 'Tools' })
    const p = await run(api, 'add_project', { name: 'CDL', label: 'CDL', repo: 'https://github.com/someone/cdl.git' })
    expect(p.project.repo).toBe('someone/cdl')
    const ph = await run(api, 'add_phase', { project: 'cdl', name: 'Now' })
    const c = await run(api, 'add_card', { phase: ph.phase.id, title: 'Crash on load', status: 'open', board: 'Ab12Cd34Ef56' })
    expect(c.card.board).toBe('Ab12Cd34Ef56')
    await expect(run(api, 'update_project', { project: 'cdl', repo: 'not a repo!' })).rejects.toThrow(/owner\/name/)
  })

  it('reports problems in words an agent can act on', async () => {
    const api = memoryApi()
    await expect(run(api, 'add_card', { phase: 'nope', title: 'x' })).rejects.toThrow(/phase doesn't exist/)
    await expect(run(api, 'add_phase', { project: 'x' })).rejects.toThrow(/name is required/)
    await expect(run(api, 'get_roadmap', { project: 'missing' })).rejects.toThrow(/no project/)
    await expect(run(api, 'add_phase', { project: 'x', name: 'y', side: 'sideways' })).rejects.toThrow(/history/)
  })
})
