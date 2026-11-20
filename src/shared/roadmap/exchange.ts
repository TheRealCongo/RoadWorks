/**
 * Roadmap export and import: a whole roadmap or one project as a .roadmap.json file another RoadWorks can import,
 * and the roadmap as Markdown for reading. Importing merges and never overwrites: every imported folder, project,
 * phase and card gets a fresh id, and a name that is already taken gets " (imported)". Pure: no Electron, no React.
 */
import {
  LIMITS,
  RoadmapError,
  STATUS_LABELS,
  applyOp,
  emptyRoadmap,
  groupsOf,
  itemsOf,
  parseRoadmap,
  phasesOf,
  projectsIn,
  type ApplyContext,
  type RoadmapDoc,
  type RoadmapGroup,
  type RoadmapItem,
  type RoadmapPhase,
  type RoadmapProject
} from './model'

export const EXPORT_FORMAT = 'roadworks-roadmap'
export const EXPORT_VERSION = 1
/** The file name ending of an export. */
export const EXPORT_EXT = '.roadmap.json'

export interface RoadmapExport {
  format: typeof EXPORT_FORMAT
  version: number
  /** 'roadmap' holds every folder and project; 'project' holds one project and the folder it sat in. */
  kind: 'roadmap' | 'project'
  exportedAt: string
  app: { name: string; version: string }
  roadmap: RoadmapDoc
}

export interface ImportResult {
  doc: RoadmapDoc
  added: { folders: number; projects: number; phases: number; cards: number }
  /** Ids of the projects as they are in `doc` after the import. */
  projects: string[]
}

const byOrder = <T extends { order?: number }>(a: [string, T], b: [string, T]): number => (a[1].order ?? 0) - (b[1].order ?? 0) || a[0].localeCompare(b[0])

/** Only what a roadmap means on any PC: no plan-board folders (local paths), no board links (workspace ids), no logo. */
function portableProject(p: RoadmapProject): RoadmapProject {
  const out: RoadmapProject = { name: p.name, order: p.order }
  if (p.group) out.group = p.group
  if (p.label) out.label = p.label
  if (p.desc) out.desc = p.desc
  if (p.repo) out.repo = p.repo
  return out
}

function portableGroup(g: RoadmapGroup): RoadmapGroup {
  return { name: g.name, order: g.order }
}

function portablePhase(p: RoadmapPhase): RoadmapPhase {
  const out: RoadmapPhase = { project: p.project, future: p.future, name: p.name, order: p.order }
  if (p.when) out.when = p.when
  if (p.note) out.note = p.note
  return out
}

function portableItem(i: RoadmapItem): RoadmapItem {
  const out: RoadmapItem = { project: i.project, phase: i.phase, s: i.s, t: i.t, order: i.order }
  if (i.d) out.d = i.d
  if (i.tag) out.tag = i.tag
  if (i.bag?.length) out.bag = [...i.bag]
  return out
}

function wrap(kind: RoadmapExport['kind'], roadmap: RoadmapDoc, app: { version: string; now: string }): RoadmapExport {
  return { format: EXPORT_FORMAT, version: EXPORT_VERSION, kind, exportedAt: app.now, app: { name: 'RoadWorks', version: app.version }, roadmap }
}

/** The whole roadmap: every folder, project, phase and card. */
export function exportRoadmap(doc: RoadmapDoc, app: { version: string; now: string }): RoadmapExport {
  const out = emptyRoadmap(doc.updatedAt || app.now)
  out.title = doc.title
  for (const [id, g] of Object.entries(doc.groups)) if (g) out.groups[id] = portableGroup(g)
  for (const [id, p] of Object.entries(doc.projects)) if (p) out.projects[id] = portableProject(p)
  for (const [id, p] of Object.entries(doc.phases)) if (p && doc.projects[p.project]) out.phases[id] = portablePhase(p)
  for (const [id, i] of Object.entries(doc.items)) if (i && out.phases[i.phase]) out.items[id] = portableItem(i)
  return wrap('roadmap', out, app)
}

/** One project with its phases and cards, and the folder it sits in (if any). */
export function exportProject(doc: RoadmapDoc, projectId: string, app: { version: string; now: string }): RoadmapExport {
  const p = doc.projects[projectId]
  if (!p) throw new RoadmapError("That project doesn't exist.", 'not_found')
  const out = emptyRoadmap(doc.updatedAt || app.now)
  out.title = doc.title
  const g = p.group ? doc.groups[p.group] : undefined
  out.projects[projectId] = portableProject(p)
  if (g && p.group) out.groups[p.group] = portableGroup(g)
  else delete out.projects[projectId].group
  for (const [id, ph] of Object.entries(doc.phases)) if (ph?.project === projectId) out.phases[id] = portablePhase(ph)
  for (const [id, i] of Object.entries(doc.items)) if (i && out.phases[i.phase]) out.items[id] = portableItem(i)
  return wrap('project', out, app)
}

export function serializeExport(e: RoadmapExport): string {
  return JSON.stringify(e, null, 1) + '\n'
}

/** Reads an export file. Throws RoadmapError with a plain message for anything else. */
export function parseExport(text: string): RoadmapExport {
  let raw: unknown
  try {
    raw = JSON.parse(text.replace(/^﻿/, ''))
  } catch {
    throw new RoadmapError('This file is not a RoadWorks roadmap export (it is not valid JSON).')
  }
  const r = raw as Record<string, unknown> | null
  if (!r || typeof r !== 'object' || Array.isArray(r)) throw new RoadmapError('This file is not a RoadWorks roadmap export.')
  if (r.format !== EXPORT_FORMAT) {
    if ('projects' in r && 'phases' in r && 'items' in r) throw new RoadmapError("This is a workspace's roadmap.json, not a roadmap export. To replace your roadmap with it, use Import a roadmap file in the roadmap's name and logo dialog.")
    throw new RoadmapError('This file is not a RoadWorks roadmap export.')
  }
  if (typeof r.version !== 'number' || !Number.isFinite(r.version) || r.version < 1) throw new RoadmapError('This roadmap export has no valid version.')
  if (r.version > EXPORT_VERSION) throw new RoadmapError('This roadmap was exported by a newer version of RoadWorks. Update RoadWorks to import it.')
  if (r.kind !== 'roadmap' && r.kind !== 'project') throw new RoadmapError('This roadmap export is damaged (it says neither roadmap nor project).')
  let roadmap: RoadmapDoc
  try {
    roadmap = parseRoadmap(JSON.stringify(r.roadmap ?? null))
  } catch {
    throw new RoadmapError('This roadmap export is damaged (it has no roadmap in it).')
  }
  if (r.kind === 'project' && Object.keys(roadmap.projects).length !== 1) throw new RoadmapError('This project export is damaged (it should hold exactly one project).')
  const app = (r.app ?? {}) as Record<string, unknown>
  return {
    format: EXPORT_FORMAT,
    version: r.version,
    kind: r.kind,
    exportedAt: typeof r.exportedAt === 'string' ? r.exportedAt : '',
    app: { name: typeof app.name === 'string' ? app.name : '', version: typeof app.version === 'string' ? app.version : '' },
    roadmap
  }
}

/** `name`, or "<name> (imported)", "<name> (imported 2)"... the first one not in `taken`, cut to fit `most` characters. */
export function freeName(name: string, taken: Set<string>, most: number): string {
  const key = (s: string): string => s.trim().toLowerCase()
  const base = name.trim() || 'Untitled'
  if (!taken.has(key(base))) return base.slice(0, most)
  for (let n = 1; ; n++) {
    const suffix = n === 1 ? ' (imported)' : ` (imported ${n})`
    const candidate = base.slice(0, Math.max(1, most - suffix.length)).trimEnd() + suffix
    if (!taken.has(key(candidate))) return candidate
  }
}

/** One record of the file through the same checks as any change; a bad one names what it was. */
function put(doc: RoadmapDoc, kind: 'groups' | 'projects' | 'phases' | 'items', data: Record<string, unknown>, ctx: ApplyContext, what: string): { doc: RoadmapDoc; id: string } {
  try {
    const r = applyOp(doc, 'set', kind, null, data, ctx)
    return { doc: r.doc, id: r.id! }
  } catch (e) {
    throw new RoadmapError(`The file has a ${what} that can't be imported: ${(e as Error).message}`)
  }
}

/**
 * Adds an export to a roadmap without changing anything already there. Folders: a whole-roadmap import brings its
 * own folders (a name that is taken gets " (imported)"); a project import goes into the folder of the same name,
 * made if there is none. Projects whose name is taken get " (imported)". Everything gets a fresh id; order follows
 * the file's, after what is already there.
 */
export function mergeExport(current: RoadmapDoc, e: RoadmapExport, ctx: ApplyContext): ImportResult {
  const src = e.roadmap
  let doc = current
  const added = { folders: 0, projects: 0, phases: 0, cards: 0 }
  const folderNames = new Set(Object.values(current.groups).filter(Boolean).map((g) => g.name.trim().toLowerCase()))
  const projectNames = new Set(Object.values(current.projects).filter(Boolean).map((p) => p.name.trim().toLowerCase()))
  const folderIds = new Map<string, string>()
  for (const [id, g] of Object.entries(src.groups).filter(([, g]) => g).sort(byOrder)) {
    if (e.kind === 'project') {
      const same = groupsOf(doc).find(([, x]) => x.name.trim().toLowerCase() === String(g.name ?? '').trim().toLowerCase())
      if (same) {
        folderIds.set(id, same[0])
        continue
      }
    }
    const name = freeName(String(g.name ?? ''), folderNames, LIMITS.folderName)
    folderNames.add(name.toLowerCase())
    const r = put(doc, 'groups', { name }, ctx, 'folder')
    doc = r.doc
    folderIds.set(id, r.id)
    added.folders++
  }
  const projectIds = new Map<string, string>()
  const projects = [...groupsOf(src).flatMap(([g]) => projectsIn(src, g)), ...projectsIn(src, null)]
  for (const [id, p] of projects) {
    const name = freeName(String(p.name ?? ''), projectNames, LIMITS.projectName)
    projectNames.add(name.toLowerCase())
    const data: Record<string, unknown> = { name }
    if (p.label) data.label = p.label
    if (p.desc) data.desc = p.desc
    if (p.repo) data.repo = p.repo
    const group = p.group ? folderIds.get(p.group) : undefined
    if (group) data.group = group
    const r = put(doc, 'projects', data, ctx, 'project')
    doc = r.doc
    projectIds.set(id, r.id)
    added.projects++
  }
  for (const [oldProject, newProject] of projectIds) {
    const { past, future } = phasesOf(src, oldProject)
    for (const [phaseId, ph] of [...past, ...future]) {
      const data: Record<string, unknown> = { project: newProject, future: ph.future === true, name: ph.name }
      if (ph.when) data.when = ph.when
      if (ph.note) data.note = ph.note
      const r = put(doc, 'phases', data, ctx, 'phase')
      doc = r.doc
      added.phases++
      for (const [, it] of itemsOf(src, phaseId)) {
        const card: Record<string, unknown> = { phase: r.id, s: it.s, t: it.t }
        if (it.d) card.d = it.d
        if (it.tag) card.tag = it.tag
        if (Array.isArray(it.bag) && it.bag.length) card.bag = it.bag
        doc = put(doc, 'items', card, ctx, 'card').doc
        added.cards++
      }
    }
  }
  return { doc, added, projects: [...projectIds.values()] }
}

/** Text that would otherwise start a Markdown block or format inline. */
function md(s: string): string {
  return s.replace(/[\\`*_[\]<>|]/g, (c) => '\\' + c).replace(/^(\s*)([#>+-]|\d+\.)(\s)/gm, '$1\\$2$3')
}

/** The roadmap for reading: folders > projects > phases > cards with their status. */
export function roadmapMarkdown(doc: RoadmapDoc): string {
  const out: string[] = [`# ${md(doc.title || 'Roadmap')}`, '']
  const project = (id: string, p: RoadmapProject): void => {
    out.push(`### ${md(p.label || id.toUpperCase())} · ${md(p.name)}`, '')
    if (p.desc) out.push(md(p.desc), '')
    if (p.repo) out.push(`GitHub: ${md(p.repo)}`, '')
    const { past, future } = phasesOf(doc, id)
    if (!past.length && !future.length) out.push('_No phases yet._', '')
    for (const [phaseId, ph] of [...past, ...future]) {
      out.push(`#### ${md(ph.name)}${ph.when ? ` (${md(ph.when)})` : ''} · ${ph.future ? 'Plan' : 'History'}`, '')
      if (ph.note) out.push(md(ph.note), '')
      const cards = itemsOf(doc, phaseId)
      if (!cards.length) out.push('_No cards._')
      for (const [, c] of cards) {
        out.push(`- **${STATUS_LABELS[c.s] ?? c.s}**: ${md(c.t)}${c.tag ? ` (${md(c.tag)})` : ''}${c.bag?.length ? ` [${c.bag.map(md).join(', ')}]` : ''}`)
        if (c.d) out.push(`  ${md(c.d).replace(/\n/g, ' ')}`)
      }
      out.push('')
    }
  }
  for (const [gid, g] of groupsOf(doc)) {
    out.push(`## ${md(g.name)}`, '')
    const list = projectsIn(doc, gid)
    if (!list.length) out.push('_No projects in this folder._', '')
    for (const [id, p] of list) project(id, p)
  }
  const loose = projectsIn(doc, null)
  if (loose.length) {
    out.push('## Other', '')
    for (const [id, p] of loose) project(id, p)
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd() + '\n'
}
