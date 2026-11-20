import { describe, expect, it } from 'vitest'
import { applyOp, emptyRoadmap, groupsOf, itemsOf, phasesOf, projectsIn, setProjectFolder, type RoadmapDoc } from '../../../src/shared/roadmap/model'
import { EXPORT_FORMAT, exportProject, exportRoadmap, freeName, mergeExport, parseExport, roadmapMarkdown, serializeExport } from '../../../src/shared/roadmap/exchange'

let n = 0
const ctx = { now: '2026-11-20T00:00:00.000Z', newId: (k: 'items' | 'phases') => `${k === 'items' ? 'i' : 'p'}-${++n}` }
const app = { version: '2.3.0', now: '2026-11-20T12:00:00.000Z' }

/** Folder Alex with Dynamic Lights (two phases, three cards, a plan-board folder and a linked board), folder Tools with one empty project. */
function sample(): RoadmapDoc {
  let d = emptyRoadmap(ctx.now)
  d = applyOp(d, 'update', 'workspace', null, { title: 'My Mods', logo: 'data:image/png;base64,iVBORw0KGgo=' }, ctx).doc
  d = applyOp(d, 'set', 'groups', null, { name: 'Alex' }, ctx).doc
  d = applyOp(d, 'set', 'groups', null, { name: 'Tools' }, ctx).doc
  d = applyOp(d, 'set', 'projects', null, { name: 'Dynamic Lights', label: 'DL', group: 'alex', desc: 'Lights as a power grid.', repo: 'someone/dl', boardId: 'Board123' }, ctx).doc
  d = setProjectFolder(d, 'dl', 'C:\\Users\\someone\\Mods\\DL', ctx.now)
  d = applyOp(d, 'set', 'projects', null, { name: 'Field Notes', label: 'FN', group: 'tools' }, ctx).doc
  d = applyOp(d, 'set', 'phases', 'p-old', { project: 'dl', name: 'Release 1', future: false, when: 'Oct' }, ctx).doc
  d = applyOp(d, 'set', 'phases', 'p-next', { project: 'dl', name: 'Next', future: true, note: 'After the patch' }, ctx).doc
  d = applyOp(d, 'set', 'items', 'i-a', { phase: 'p-old', t: 'Grid cut', s: 'done', tag: 'Tested live', bag: ['grid'] }, ctx).doc
  d = applyOp(d, 'set', 'items', 'i-b', { phase: 'p-next', t: 'Breakers', s: 'plan', d: 'Trip when overloaded', board: 'Board456' }, ctx).doc
  d = applyOp(d, 'set', 'items', 'i-c', { phase: 'p-next', t: 'Crash on load', s: 'open' }, ctx).doc
  return d
}

/** The roadmap as names only, ids left out, to compare two roadmaps. */
function shape(d: RoadmapDoc): unknown {
  return groupsOf(d).map(([gid, g]) => ({
    folder: g.name,
    projects: projectsIn(d, gid).map(([pid, p]) => ({
      name: p.name,
      label: p.label,
      desc: p.desc ?? '',
      repo: p.repo ?? '',
      phases: [...phasesOf(d, pid).past, ...phasesOf(d, pid).future].map(([phid, ph]) => ({
        name: ph.name,
        future: ph.future,
        when: ph.when ?? '',
        note: ph.note ?? '',
        cards: itemsOf(d, phid).map(([, c]) => ({ t: c.t, s: c.s, d: c.d ?? '', tag: c.tag ?? '', bag: c.bag ?? [] }))
      }))
    }))
  }))
}

describe('roadmap export and import', () => {
  it('round trip: a whole roadmap exported and imported into an empty one comes back the same, with fresh ids', () => {
    const src = sample()
    const file = serializeExport(exportRoadmap(src, app))
    const parsed = parseExport(file)
    expect(parsed).toMatchObject({ format: EXPORT_FORMAT, version: 1, kind: 'roadmap', exportedAt: app.now, app: { name: 'RoadWorks', version: '2.3.0' } })
    const r = mergeExport(emptyRoadmap(ctx.now), parsed, ctx)
    expect(shape(r.doc)).toEqual(shape(src))
    expect(r.added).toEqual({ folders: 2, projects: 2, phases: 2, cards: 3 })
    // Fresh phase and card ids: none of the file's ids are reused.
    for (const id of ['p-old', 'p-next']) expect(r.doc.phases[id]).toBeUndefined()
    for (const id of ['i-a', 'i-b', 'i-c']) expect(r.doc.items[id]).toBeUndefined()
  })

  it('leaves out local paths, board links and the logo', () => {
    const text = serializeExport(exportRoadmap(sample(), app))
    expect(text).not.toMatch(/someone\\\\Mods|Board123|Board456|data:image/)
    const one = serializeExport(exportProject(sample(), 'dl', app))
    expect(one).not.toMatch(/Mods\\\\DL|Board123|Board456/)
  })

  it('never overwrites: importing next to existing work gives every record a new id and renames taken names', () => {
    const cur = sample()
    const before = JSON.stringify(cur)
    const r = mergeExport(cur, parseExport(serializeExport(exportRoadmap(sample(), app))), ctx)
    // What was there is untouched (mergeExport works on a copy).
    expect(JSON.stringify(cur)).toBe(before)
    for (const [id, p] of Object.entries(cur.projects)) expect(r.doc.projects[id]).toEqual(p)
    for (const [id, i] of Object.entries(cur.items)) expect(r.doc.items[id]).toEqual(i)
    expect(groupsOf(r.doc).map(([, g]) => g.name)).toEqual(['Alex', 'Tools', 'Alex (imported)', 'Tools (imported)'])
    const names = Object.values(r.doc.projects).map((p) => p.name).sort()
    expect(names).toEqual(['Dynamic Lights', 'Dynamic Lights (imported)', 'Field Notes', 'Field Notes (imported)'])
    expect(Object.keys(r.doc.items)).toHaveLength(6)
    expect(r.projects.every((id) => !cur.projects[id])).toBe(true)
    // A second import of the same file takes the next free name.
    const again = mergeExport(r.doc, parseExport(serializeExport(exportRoadmap(sample(), app))), ctx)
    expect(Object.values(again.doc.projects).map((p) => p.name)).toContain('Dynamic Lights (imported 2)')
  })

  it('a single project goes into the folder of the same name, or a new one, with its phases and cards', () => {
    const e = parseExport(serializeExport(exportProject(sample(), 'dl', app)))
    expect(e.kind).toBe('project')
    expect(Object.keys(e.roadmap.groups)).toEqual(['alex'])
    expect(Object.keys(e.roadmap.projects)).toEqual(['dl'])
    // Into a roadmap that has an Alex folder: it lands there, no new folder.
    let target = applyOp(emptyRoadmap(ctx.now), 'set', 'groups', null, { name: 'alex ' }, ctx).doc
    target = applyOp(target, 'set', 'groups', null, { name: 'Other' }, ctx).doc
    const r = mergeExport(target, e, ctx)
    expect(r.added).toEqual({ folders: 0, projects: 1, phases: 2, cards: 3 })
    expect(r.doc.projects[r.projects[0]]).toMatchObject({ name: 'Dynamic Lights', group: 'alex', label: 'DL', repo: 'someone/dl' })
    expect(r.doc.projects[r.projects[0]].folder).toBeUndefined()
    // Into an empty roadmap: the folder comes with it.
    const fresh = mergeExport(emptyRoadmap(ctx.now), e, ctx)
    expect(groupsOf(fresh.doc).map(([, g]) => g.name)).toEqual(['Alex'])
    expect(Object.values(fresh.doc.items).find((c) => c.t === 'Breakers')?.board).toBeUndefined()
  })

  it('refuses other files and newer versions with a plain message', () => {
    expect(() => parseExport('not json')).toThrow(/not a RoadWorks roadmap export/)
    expect(() => parseExport('[]')).toThrow(/not a RoadWorks roadmap export/)
    expect(() => parseExport(JSON.stringify({ format: 'something-else', version: 1 }))).toThrow(/not a RoadWorks roadmap export/)
    expect(() => parseExport(JSON.stringify(sample()))).toThrow(/roadmap\.json, not a roadmap export/)
    const good = JSON.parse(serializeExport(exportRoadmap(sample(), app)))
    expect(() => parseExport(JSON.stringify({ ...good, version: 2 }))).toThrow(/newer version of RoadWorks/)
    expect(() => parseExport(JSON.stringify({ ...good, version: 'one' }))).toThrow(/no valid version/)
    expect(() => parseExport(JSON.stringify({ ...good, kind: 'board' }))).toThrow(/damaged/)
    expect(() => parseExport(JSON.stringify({ ...good, roadmap: null }))).toThrow(/damaged/)
    expect(() => parseExport(JSON.stringify({ ...good, kind: 'project' }))).toThrow(/exactly one project/)
  })

  it('a bad record in the file stops the import and names it, leaving the roadmap as it was', () => {
    const good = JSON.parse(serializeExport(exportRoadmap(sample(), app)))
    good.roadmap.items['i-b'].s = 'finished'
    const cur = sample()
    expect(() => mergeExport(cur, parseExport(JSON.stringify(good)), ctx)).toThrow(/card that can't be imported: Status must be one of/)
    expect(Object.keys(cur.items)).toHaveLength(3)
  })

  it('freeName fits the suffix inside the limit', () => {
    expect(freeName('Tools', new Set(), 40)).toBe('Tools')
    expect(freeName('Tools', new Set(['tools']), 40)).toBe('Tools (imported)')
    expect(freeName('x'.repeat(40), new Set(['x'.repeat(40)]), 40)).toHaveLength(40)
  })

  it('Markdown for reading: folders, projects, phases and cards with their status', () => {
    const text = roadmapMarkdown(sample())
    expect(text).toContain('# My Mods')
    expect(text).toContain('## Alex')
    expect(text).toContain('### DL · Dynamic Lights')
    expect(text).toContain('#### Release 1 (Oct) · History')
    expect(text).toContain('#### Next · Plan')
    expect(text).toContain('- **Done**: Grid cut (Tested live) [grid]')
    expect(text).toContain('- **Open**: Crash on load')
    expect(text).toContain('  Trip when overloaded')
    expect(text.indexOf('Release 1')).toBeLessThan(text.indexOf('Next · Plan'))
    expect(text).not.toMatch(/Board456|Mods\\DL/)
  })
})
