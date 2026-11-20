import { describe, expect, it } from 'vitest'
import {
  applyOp,
  emptyRoadmap,
  groupsOf,
  starterRoadmap,
  parseRoadmap,
  phasesOf,
  projectsIn,
  RoadmapError,
  serializeRoadmap,
  setProjectFolder,
  type RoadmapDoc
} from '../../../src/shared/roadmap/model'

let n = 0
const ctx = { now: '2026-10-14T00:00:00.000Z', newId: (k: 'items' | 'phases') => `${k === 'items' ? 'i' : 'p'}-${++n}` }

function build(): RoadmapDoc {
  let d = emptyRoadmap(ctx.now)
  d = applyOp(d, 'set', 'groups', null, { name: 'Alex' }, ctx).doc
  d = applyOp(d, 'set', 'projects', null, { name: 'Dynamic Lights', label: 'cdl', group: 'alex' }, ctx).doc
  d = applyOp(d, 'set', 'phases', 'p-hist', { project: 'cdl', name: 'Done', future: false }, ctx).doc
  d = applyOp(d, 'set', 'phases', 'p-next', { project: 'cdl', name: 'Next' }, ctx).doc
  d = applyOp(d, 'set', 'items', 'i-a', { phase: 'p-next', t: 'Desync test', s: 'test' }, ctx).doc
  return d
}

describe('roadmap model', () => {
  it('creates readable ids for folders and projects and fills defaults', () => {
    const d = build()
    expect(Object.keys(d.groups)).toEqual(['alex'])
    expect(d.projects.cdl).toMatchObject({ name: 'Dynamic Lights', label: 'CDL', group: 'alex', order: 10 })
    expect(d.phases['p-next'].future).toBe(true)
    expect(d.items['i-a']).toMatchObject({ project: 'cdl', s: 'test', order: 10 })
    const second = applyOp(d, 'set', 'projects', null, { name: 'Dynamic Lights', label: 'cdl', group: 'alex' }, ctx)
    expect(second.id).toBe('cdl2')
  })

  it('does not change the document it was given', () => {
    const d = build()
    const before = JSON.stringify(d)
    applyOp(d, 'update', 'items', 'i-a', { s: 'done' }, ctx)
    expect(JSON.stringify(d)).toBe(before)
  })

  it('validates statuses, titles, links and logos', () => {
    const d = build()
    expect(() => applyOp(d, 'set', 'items', null, { phase: 'p-next', t: 'x', s: 'nope' }, ctx)).toThrow(/Status must be one of/)
    expect(() => applyOp(d, 'set', 'items', null, { phase: 'p-next', t: '   ' }, ctx)).toThrow(/title can't be empty/)
    expect(() => applyOp(d, 'set', 'items', null, { phase: 'missing', t: 'x' }, ctx)).toThrow(/phase doesn't exist/)
    expect(() => applyOp(d, 'update', 'projects', 'cdl', { group: 'nope' }, ctx)).toThrow(/folder doesn't exist/)
    expect(() => applyOp(d, 'update', 'workspace', null, { logo: 'data:text/html;base64,PHNjcmlwdD4=' }, ctx)).toThrow(/PNG, JPG/)
    expect(() => applyOp(d, 'update', 'workspace', null, { logo: 'data:image/png;base64,' + 'A'.repeat(400_100) }, ctx)).toThrow(/too large/)
    const ok = applyOp(d, 'update', 'workspace', null, { title: 'My Mods', logo: 'data:image/png;base64,iVBORw0KGgo=' }, ctx).doc
    expect(ok.title).toBe('My Mods')
    expect(applyOp(ok, 'update', 'workspace', null, { logo: '' }, ctx).doc.logo).toBeUndefined()
  })

  it('refuses to delete a folder, project or phase that still has content', () => {
    const d = build()
    expect(() => applyOp(d, 'delete', 'groups', 'alex', null, ctx)).toThrow(/folder's projects first/)
    expect(() => applyOp(d, 'delete', 'projects', 'cdl', null, ctx)).toThrow(/project's phases first/)
    expect(() => applyOp(d, 'delete', 'phases', 'p-next', null, ctx)).toThrow(/phase's cards first/)
    const gone = applyOp(d, 'delete', 'items', 'i-a', null, ctx).doc
    expect(applyOp(gone, 'delete', 'phases', 'p-next', null, ctx).doc.phases['p-next']).toBeUndefined()
    expect(() => applyOp(d, 'delete', 'items', 'nope', null, ctx)).toThrow(RoadmapError)
  })

  it('moves a card to the bottom of another phase and keeps its project', () => {
    const d = build()
    const moved = applyOp(d, 'update', 'items', 'i-a', { phase: 'p-hist', s: 'done' }, ctx).doc
    expect(moved.items['i-a']).toMatchObject({ phase: 'p-hist', project: 'cdl', s: 'done', order: 10 })
  })

  it('reads older files without folders and round-trips', () => {
    const old = { schema: 1, title: 'Old', projects: { a: { name: 'A', order: 10 } }, phases: {}, items: {}, updatedAt: '' }
    const d = parseRoadmap(JSON.stringify(old))
    expect(d.groups).toEqual({})
    expect(projectsIn(d, null).map(([id]) => id)).toEqual(['a'])
    expect(parseRoadmap(serializeRoadmap(d))).toEqual(d)
    expect(() => parseRoadmap('{ broken')).toThrow(/syntax error/)
  })

  it('sets the plan-board folder outside applyOp only', () => {
    const d = build()
    expect(() => applyOp(d, 'update', 'projects', 'cdl', { folder: 'C:\\Windows' }, ctx).doc.projects.cdl.folder).not.toThrow()
    expect(applyOp(d, 'update', 'projects', 'cdl', { folder: 'C:\\Windows' }, ctx).doc.projects.cdl.folder).toBeUndefined()
    expect(setProjectFolder(d, 'cdl', 'D:\\Mods\\CDL', ctx.now).projects.cdl.folder).toBe('D:\\Mods\\CDL')
  })

  it('a new roadmap starts empty, called Roadmap, with no folders and no logo', () => {
    const d = starterRoadmap(ctx.now)
    expect(d.title).toBe('Roadmap')
    expect(d.logo).toBeUndefined()
    expect(groupsOf(d)).toEqual([])
    expect(Object.keys(d.projects)).toHaveLength(0)
  })
})
