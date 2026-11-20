/**
 * The roadmap: folders of projects, each with phases (columns) of cards. Ported from the
 * Development Roadmap app, same file format (`roadmap.json` in the workspace folder).
 * Pure: no Electron, no React. Every change goes through applyOp, which validates it, fills
 * defaults and returns a new document.
 */

export const STATUSES = ['done', 'test', 'open', 'plan', 'idea', 'shelved'] as const
export type Status = (typeof STATUSES)[number]

export const STATUS_LABELS: Record<Status, string> = {
  done: 'Done',
  test: 'Needs test',
  open: 'Open',
  plan: 'Planned',
  idea: 'Idea',
  shelved: 'Shelved'
}

export const DEFAULT_TITLE = 'Roadmap'

export interface RoadmapGroup {
  name: string
  order: number
  updatedAt?: string
}

export interface RoadmapProject {
  name: string
  group?: string
  label?: string
  desc?: string
  order: number
  /** The board holding this project's plan boards. */
  boardId?: string
  /** A folder on disk that receives a copy of every plan board (set from a folder dialog only). */
  folder?: string
  /** The project's GitHub repository, `owner/name`. */
  repo?: string
  updatedAt?: string
}

export interface RoadmapPhase {
  project: string
  /** false = history (left of TODAY), true = plan (right of TODAY). */
  future: boolean
  name: string
  when?: string
  note?: string
  order: number
  updatedAt?: string
}

export interface RoadmapItem {
  project: string
  phase: string
  s: Status
  t: string
  d?: string
  tag?: string
  bag?: string[]
  /** A board in this workspace that documents the card's work (e.g. one made from the Bug triage template). */
  board?: string
  order: number
  updatedAt?: string
}

export interface RoadmapDoc {
  schema: number
  title: string
  logo?: string
  groups: Record<string, RoadmapGroup>
  projects: Record<string, RoadmapProject>
  phases: Record<string, RoadmapPhase>
  items: Record<string, RoadmapItem>
  updatedAt: string
}

export type Kind = 'groups' | 'projects' | 'phases' | 'items' | 'workspace'
export type Op = 'set' | 'update' | 'delete'

export class RoadmapError extends Error {
  constructor(
    message: string,
    readonly code: 'invalid' | 'not_found' = 'invalid'
  ) {
    super(message)
  }
}

export interface ApplyContext {
  now: string
  /** A fresh random id for a card or phase. */
  newId(kind: 'items' | 'phases'): string
}

const ID = /^[A-Za-z0-9_.~:@+-]{1,80}$/
/** The longest each text field of the roadmap may be. clean() keeps these; the agent tools refuse longer text instead of cutting it. */
export const LIMITS = {
  cardTitle: 120,
  details: 500,
  proof: 60,
  chip: 40,
  chips: 20,
  when: 40,
  phaseName: 60,
  phaseNote: 120,
  folderName: 40,
  projectName: 60,
  label: 8,
  description: 600,
  roadmapTitle: 60
} as const
const LOGO = /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/
const MAX_LOGO = 400_000
const NOUN: Record<string, string> = { items: 'card', phases: 'phase', groups: 'folder', projects: 'project' }

export function emptyRoadmap(now: string): RoadmapDoc {
  return { schema: 1, title: DEFAULT_TITLE, groups: {}, projects: {}, phases: {}, items: {}, updatedAt: now }
}

/** What a workspace without a roadmap.json shows (and saves on its first change): an empty roadmap called "Roadmap". */
export function starterRoadmap(now: string): RoadmapDoc {
  return emptyRoadmap(now)
}

/** Reads a roadmap file. Older files without folders get an empty `groups`. */
export function parseRoadmap(text: string): RoadmapDoc {
  let raw: unknown
  try {
    raw = JSON.parse(text.replace(/^﻿/, ''))
  } catch (e) {
    throw new RoadmapError(`roadmap.json has a syntax error: ${(e as Error).message}`)
  }
  const d = raw as Record<string, unknown>
  if (!d || typeof d !== 'object' || Array.isArray(d)) throw new RoadmapError('roadmap.json must hold one object.')
  for (const k of ['projects', 'phases', 'items'])
    if (!isObj(d[k])) throw new RoadmapError('roadmap.json needs "projects", "phases" and "items" objects.')
  const doc = d as unknown as RoadmapDoc
  if (!isObj(doc.groups)) doc.groups = {}
  if (typeof doc.title !== 'string') doc.title = DEFAULT_TITLE
  if (typeof doc.schema !== 'number') doc.schema = 1
  if (typeof doc.updatedAt !== 'string') doc.updatedAt = ''
  return doc
}

export function serializeRoadmap(doc: RoadmapDoc): string {
  return JSON.stringify(doc, null, 1) + '\n'
}

function isObj(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v)
}

function text(v: unknown, limit: number, field: string, required: boolean): string {
  if (typeof v !== 'string') throw new RoadmapError(`${field} must be text.`)
  const s = v.trim().slice(0, limit)
  if (required && !s) throw new RoadmapError(`${field} can't be empty.`)
  return s
}

const REPO = /^[A-Za-z0-9_.-]{1,100}\/[A-Za-z0-9_.-]{1,100}$/

/** "owner/name" from what people paste: owner/name, a github.com link, or a git remote. '' clears it. */
export function normalizeRepo(v: string): string {
  let s = v.trim()
  if (!s) return ''
  s = s.replace(/^git@github\.com:/i, '').replace(/^(https?:\/\/)?(www\.)?github\.com\//i, '')
  s = s.replace(/[?#].*$/, '').replace(/\/+$/, '').replace(/\.git$/i, '')
  const [owner, name] = s.split('/')
  const repo = owner && name ? `${owner}/${name}` : s
  if (!REPO.test(repo) || repo.length > 100) throw new RoadmapError('Give the repo as owner/name or a GitHub link.')
  return repo
}

const BOARD_ID = /^[0-9A-Za-z_-]{1,64}$/

function number(v: unknown, field: string): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new RoadmapError(`${field} must be a number.`)
  return v
}

/** Validates the fields `data` carries for `kind`; `partial` is an update (no required fields). */
export function clean(kind: Exclude<Kind, 'workspace'>, data: Record<string, unknown>, partial: boolean): Record<string, unknown> {
  const o: Record<string, unknown> = {}
  const has = (k: string): boolean => Object.prototype.hasOwnProperty.call(data, k) && data[k] !== undefined
  if (kind === 'items') {
    if (has('project')) o.project = text(data.project, 80, 'project', true)
    if (has('phase')) o.phase = text(data.phase, 80, 'phase', true)
    if (has('s')) {
      if (!STATUSES.includes(data.s as Status)) throw new RoadmapError(`Status must be one of: ${STATUSES.join(', ')}.`)
      o.s = data.s
    } else if (!partial) o.s = 'plan'
    if (has('t')) o.t = text(data.t, LIMITS.cardTitle, 'title', true)
    if (has('d')) o.d = text(data.d, LIMITS.details, 'details', false)
    if (has('tag')) o.tag = text(data.tag, LIMITS.proof, 'proof tag', false)
    if (has('bag')) {
      if (!Array.isArray(data.bag)) throw new RoadmapError('chips must be a list of text.')
      o.bag = data.bag.map((x) => text(x, LIMITS.chip, 'chip', false)).filter(Boolean).slice(0, LIMITS.chips)
    }
    if (has('board')) {
      const b = text(data.board, 64, 'board', false)
      if (b && !BOARD_ID.test(b)) throw new RoadmapError('That board id is not valid.')
      o.board = b
    }
    if (has('order')) o.order = number(data.order, 'order')
    if (!partial && (!o.phase || !o.t)) throw new RoadmapError('A card needs a phase and a title.')
  } else if (kind === 'phases') {
    if (has('project')) o.project = text(data.project, 80, 'project', true)
    if (has('future')) o.future = data.future === true
    else if (!partial) o.future = true
    if (has('when')) o.when = text(data.when, LIMITS.when, 'when', false)
    if (has('name')) o.name = text(data.name, LIMITS.phaseName, 'phase name', true)
    if (has('note')) o.note = text(data.note, LIMITS.phaseNote, 'note', false)
    if (has('order')) o.order = number(data.order, 'order')
    if (!partial && (!o.project || !o.name)) throw new RoadmapError('A phase needs a project and a name.')
  } else if (kind === 'groups') {
    if (has('name')) o.name = text(data.name, LIMITS.folderName, 'folder name', true)
    if (has('order')) o.order = number(data.order, 'order')
    if (!partial && !o.name) throw new RoadmapError('A folder needs a name.')
  } else {
    if (has('name')) o.name = text(data.name, LIMITS.projectName, 'project name', true)
    if (has('group')) o.group = text(data.group, 80, 'folder', false)
    if (has('label')) o.label = text(data.label, LIMITS.label, 'tab label', false).toUpperCase()
    if (has('desc')) o.desc = text(data.desc, LIMITS.description, 'description', false)
    if (has('repo')) o.repo = normalizeRepo(text(data.repo, 200, 'repo', false))
    if (has('order')) o.order = number(data.order, 'order')
    if (has('boardId')) {
      const b = text(data.boardId, 64, 'board', false)
      if (b && !/^[0-9A-Za-z_-]{1,64}$/.test(b)) throw new RoadmapError('That board id is not valid.')
      o.boardId = b
    }
    if (!partial && !o.name) throw new RoadmapError('A project needs a name.')
  }
  return o
}

function nextOrder(doc: RoadmapDoc, kind: Exclude<Kind, 'workspace'>, rec: Record<string, unknown>): number {
  let max = 0
  for (const r of Object.values(doc[kind]) as Record<string, unknown>[]) {
    if (!r) continue
    if (kind === 'items' && r.phase !== rec.phase) continue
    if (kind === 'phases' && r.project !== rec.project) continue
    if (typeof r.order === 'number' && r.order > max) max = r.order
  }
  return Math.floor(max / 10) * 10 + 10
}

function readableId(doc: RoadmapDoc, kind: 'groups' | 'projects', rec: Record<string, unknown>): string {
  let basis = kind === 'groups' ? String(rec.name ?? '') : String(rec.label ?? '')
  if (!basis)
    basis = String(rec.name ?? '')
      .split(/[\s_-]+/)
      .filter((w) => /^[\p{L}\p{N}]/u.test(w))
      .map((w) => w[0])
      .join('')
  let root = basis.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 16)
  if (!root) root = kind === 'groups' ? 'folder' : 'project'
  let id = root
  for (let n = 2; doc[kind][id]; n++) id = root + n
  return id
}

function guardDelete(doc: RoadmapDoc, kind: string, id: string): void {
  if (kind === 'groups' && Object.values(doc.projects).some((p) => p?.group === id)) throw new RoadmapError("Move or delete this folder's projects first.")
  if (kind === 'projects' && Object.values(doc.phases).some((p) => p?.project === id)) throw new RoadmapError("Delete or move this project's phases first.")
  if (kind === 'phases' && Object.values(doc.items).some((i) => i?.phase === id)) throw new RoadmapError("Move or delete this phase's cards first.")
}

/** A card's phase must exist and belong to the card's project; a phase's project and a project's folder must exist. */
function checkLinks(doc: RoadmapDoc, kind: string, rec: Record<string, unknown>): void {
  if (kind === 'projects' && rec.group && !doc.groups[rec.group as string]) throw new RoadmapError("That folder doesn't exist.")
  if (kind === 'phases' && !doc.projects[rec.project as string]) throw new RoadmapError("That project doesn't exist.")
  if (kind === 'items') {
    const phase = doc.phases[rec.phase as string]
    if (!phase) throw new RoadmapError("That phase doesn't exist.")
    if (!rec.project) rec.project = phase.project
    if (phase.project !== rec.project) throw new RoadmapError('That phase belongs to a different project.')
  }
}

/**
 * One change. op "set" creates (no id) or replaces, "update" merges, "delete" removes (only when
 * nothing depends on the record). kind "workspace" changes the roadmap's title and logo.
 * Returns the new document and the record id.
 */
export function applyOp(
  current: RoadmapDoc,
  op: Op,
  kind: Kind,
  id: string | null,
  data: Record<string, unknown> | null,
  ctx: ApplyContext
): { doc: RoadmapDoc; id: string | null } {
  if (op !== 'set' && op !== 'update' && op !== 'delete') throw new RoadmapError('Unknown change.')
  if (!['groups', 'projects', 'phases', 'items', 'workspace'].includes(kind)) throw new RoadmapError('Unknown kind of record.')
  if (id !== null && !ID.test(id)) throw new RoadmapError("That id isn't valid.")
  const d = data ?? {}
  const doc = structuredClone(current)
  if (kind === 'workspace') {
    if ('title' in d) doc.title = text(d.title, LIMITS.roadmapTitle, 'title', true)
    if ('logo' in d) {
      const logo = d.logo
      if (logo === '' || logo === null || logo === undefined) delete doc.logo
      else if (typeof logo !== 'string' || !LOGO.test(logo)) throw new RoadmapError('The logo must be a PNG, JPG, WebP or GIF image.')
      else if (logo.length > MAX_LOGO) throw new RoadmapError('That logo is too large. Use a smaller image.')
      else doc.logo = logo
    }
    doc.updatedAt = ctx.now
    return { doc, id: null }
  }
  const table = doc[kind] as unknown as Record<string, Record<string, unknown>>
  if (op === 'delete') {
    if (!id) throw new RoadmapError('Say which record to delete.')
    if (!table[id]) throw new RoadmapError(`That ${NOUN[kind]} doesn't exist.`, 'not_found')
    guardDelete(doc, kind, id)
    delete table[id]
  } else if (op === 'set') {
    const rec = clean(kind, d, false)
    const newId = id ?? (kind === 'items' || kind === 'phases' ? ctx.newId(kind) : readableId(doc, kind, rec))
    if (rec.order === undefined) rec.order = nextOrder(doc, kind, rec)
    rec.updatedAt = ctx.now
    checkLinks(doc, kind, rec)
    table[newId] = rec
    id = newId
  } else {
    if (!id) throw new RoadmapError('Say which record to change.')
    const cur = table[id]
    if (!cur) throw new RoadmapError(`That ${NOUN[kind]} doesn't exist.`, 'not_found')
    const patch = clean(kind, d, true)
    const merged: Record<string, unknown> = { ...cur, ...patch }
    if (kind === 'items' && patch.phase && !patch.project) {
      const np = doc.phases[patch.phase as string]
      if (np) merged.project = np.project
    }
    if (patch.phase && patch.order === undefined && patch.phase !== cur.phase) merged.order = nextOrder(doc, kind, merged)
    merged.updatedAt = ctx.now
    checkLinks(doc, kind, merged)
    table[id] = merged
  }
  doc.updatedAt = ctx.now
  return { doc, id }
}

/** Sets a project's plan-board folder. Separate from applyOp: only the app sets it, from a folder dialog. */
export function setProjectFolder(current: RoadmapDoc, projectId: string, folder: string | null, now: string): RoadmapDoc {
  const doc = structuredClone(current)
  const p = doc.projects[projectId]
  if (!p) throw new RoadmapError("That project doesn't exist.", 'not_found')
  if (folder) p.folder = folder
  else delete p.folder
  p.updatedAt = now
  doc.updatedAt = now
  return doc
}

// ------------------------------------------------------------------ views

const byOrder = <T extends { order?: number }>(a: [string, T], b: [string, T]): number =>
  (a[1].order ?? 0) - (b[1].order ?? 0) || a[0].localeCompare(b[0])

export function groupsOf(doc: RoadmapDoc): [string, RoadmapGroup][] {
  return Object.entries(doc.groups).filter(([, g]) => g).sort(byOrder)
}

export function projectsIn(doc: RoadmapDoc, group: string | null): [string, RoadmapProject][] {
  return Object.entries(doc.projects)
    .filter(([, p]) => p && (group === null ? !(p.group && doc.groups[p.group]) : p.group === group))
    .sort(byOrder)
}

/** History phases then plan phases, each in order. */
export function phasesOf(doc: RoadmapDoc, project: string): { past: [string, RoadmapPhase][]; future: [string, RoadmapPhase][] } {
  const all = Object.entries(doc.phases).filter(([, p]) => p?.project === project).sort(byOrder)
  return { past: all.filter(([, p]) => !p.future), future: all.filter(([, p]) => p.future) }
}

export function itemsOf(doc: RoadmapDoc, phase: string): [string, RoadmapItem][] {
  return Object.entries(doc.items).filter(([, i]) => i?.phase === phase).sort(byOrder)
}

