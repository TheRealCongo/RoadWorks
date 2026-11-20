/**
 * Roadmap tools for agents, served next to the board tools by the same MCP server.
 * Agents speak in folders, projects, phases and cards; this maps their words onto the stored fields.
 */
import type { ToolDef } from '../agent/tools'
import {
  DEFAULT_TITLE,
  LIMITS,
  RoadmapError,
  STATUSES,
  groupsOf,
  itemsOf,
  phasesOf,
  projectsIn,
  type Kind,
  type Op,
  type RoadmapDoc,
  type RoadmapItem,
  type RoadmapPhase,
  type RoadmapProject
} from './model'

const str = { type: 'string' }
/** Text the roadmap keeps up to a limit (the same LIMITS the tools enforce): the description says so, and over it the tool refuses. */
const txt = (most: number, what = ''): Record<string, unknown> => ({ type: 'string', description: `${what ? what + ' ' : ''}(most ${most} characters)` })
const REFUSES = ' Text over its limit is refused, never cut: shorten it and call again.'
const chipsOf = (what = ''): Record<string, unknown> => ({
  type: 'array',
  items: str,
  description: `${what ? what + ' ' : ''}Short labels (most ${LIMITS.chips} chips, each most ${LIMITS.chip} characters).`
})
const num = { type: 'number' }
const status = {
  type: 'string',
  enum: [...STATUSES],
  description:
    'done = finished and verified; test = built but not yet checked; open = a bug or a decision still owed; plan = planned; idea = not scheduled; shelved = parked or dropped.'
}
const obj = (properties: Record<string, unknown>, required: string[] = []): Record<string, unknown> => ({
  type: 'object',
  properties,
  ...(required.length ? { required } : {}),
  additionalProperties: false
})
const tool = (name: string, title: string, description: string, inputSchema: Record<string, unknown>, write: boolean): ToolDef => ({
  name,
  title,
  description,
  inputSchema,
  write,
  hub: false
})

export const ROADMAP_TOOLS: ToolDef[] = [
  tool(
    'get_roadmap',
    'Read the roadmap',
    "Read the roadmap (RoadWorks' Roadmap view). Without a project: the roadmap's title, its folders and the projects in each with card counts. With a project id: its phases in order (history first, then plans) with every card and its id. Call this before changing the roadmap.",
    obj({ project: { type: 'string', description: 'Project id from the overview. Leave out for the overview.' } }),
    false
  ),
  tool(
    'github_history',
    "Read a project's GitHub history",
    "What happened in a project's repo since a date: releases, merged pull requests, closed and open issues and commits (from GitHub when the project has a repo, else commits from its local git folder). Use it to bring the roadmap up to date: merged pull requests and closed issues become done cards (proof like \"PR #42 merged\"), releases mark finished phases, open issues become open or planned cards. Update existing cards (find_cards) rather than adding duplicates.",
    obj({ project: { type: 'string', description: 'Project id.' }, since: { type: 'string', description: 'ISO date. Default: 90 days ago.' } }, ['project']),
    false
  ),
  tool(
    'create_card_board',
    'Make a board for a roadmap card',
    "Make a board from a template (default: Bug triage) under the card's project and link it to the card, to document the work, for example a bug's triage and fix. The card then appears on the board's kanban and moves between its columns whenever the card's status changes. Returns the board id.",
    obj({ card: str, template: { type: 'string', description: 'Template name, e.g. "Bug triage". Default: Bug triage.' }, title: { type: 'string', description: 'Board title. Default: "<template>: <card title>".' } }, ['card']),
    true
  ),
  tool(
    'find_cards',
    'Find roadmap cards',
    'Search roadmap card titles, details and proof tags. Use it to update an existing card instead of adding a duplicate. Shows at most 50 cards; when more match, the answer says how many and asks you to narrow with query, project or status.',
    obj({ query: { type: 'string', description: 'Words to look for; empty lists every card matching the filters.' }, project: str, status }),
    false
  ),
  tool(
    'add_folder',
    'Add a roadmap folder',
    'Add a folder (a dropdown in the Roadmap view) that groups projects, e.g. one per game or area of work. Returns its id.' + REFUSES,
    obj({ name: txt(LIMITS.folderName) }, ['name']),
    true
  ),
  tool(
    'update_folder',
    'Change a roadmap folder',
    'Rename a folder or change its position.' + REFUSES,
    obj({ folder: str, name: txt(LIMITS.folderName), order: num }, ['folder']),
    true
  ),
  tool('delete_folder', 'Delete a roadmap folder', 'Delete a folder. Only works once it has no projects left.', obj({ folder: str }, ['folder']), true),
  tool(
    'add_project',
    'Add a roadmap project',
    'Add a project inside a folder. Returns its id.' + REFUSES,
    obj(
      {
        name: txt(LIMITS.projectName),
        label: { type: 'string', description: `Short label (most ${LIMITS.label} characters). Made from the initials if left out.` },
        description: txt(LIMITS.description),
        folder: { type: 'string', description: 'Folder id. Leave out to use the first folder.' },
        repo: { type: 'string', description: 'GitHub repo, owner/name.' }
      },
      ['name']
    ),
    true
  ),
  tool(
    'update_project',
    'Change a roadmap project',
    "Change a project name, label, description, GitHub repo, folder or position. Only the fields you give change." + REFUSES,
    obj({ project: str, name: txt(LIMITS.projectName), label: txt(LIMITS.label), description: txt(LIMITS.description), repo: { type: 'string', description: 'GitHub repo, owner/name ("" to clear).' }, folder: str, order: num }, ['project']),
    true
  ),
  tool('delete_project', 'Delete a roadmap project', 'Delete a project. Only works once it has no phases left.', obj({ project: str }, ['project']), true),
  tool(
    'add_phase',
    'Add a roadmap phase',
    'Add a phase (a column) to a project. history phases hold finished work (left of TODAY); plan phases hold work ahead. Returns its id.' + REFUSES,
    obj(
      {
        project: str,
        name: txt(LIMITS.phaseName),
        side: { type: 'string', enum: ['history', 'plan'], description: 'Default: plan.' },
        when: { type: 'string', description: `Short date or stage label, e.g. "Oct 13", "Now", "Next" (most ${LIMITS.when} characters).` },
        note: txt(LIMITS.phaseNote)
      },
      ['project', 'name']
    ),
    true
  ),
  tool(
    'update_phase',
    'Change a roadmap phase',
    "Change a phase's name, date label, note, side or position." + REFUSES,
    obj({ phase: str, name: txt(LIMITS.phaseName), when: txt(LIMITS.when), note: txt(LIMITS.phaseNote), side: { type: 'string', enum: ['history', 'plan'] }, order: num }, ['phase']),
    true
  ),
  tool('delete_phase', 'Delete a roadmap phase', 'Delete a phase. Only works once it has no cards left.', obj({ phase: str }, ['phase']), true),
  tool(
    'add_card',
    'Add a roadmap card',
    'Add a card to a phase (at the bottom). Returns its id.' + REFUSES,
    obj(
      {
        phase: str,
        title: txt(LIMITS.cardTitle),
        status,
        details: txt(LIMITS.details, 'One or two plain sentences.'),
        proof: txt(LIMITS.proof, 'The strongest evidence so far, e.g. "Tested live", "Compiles".'),
        chips: chipsOf(),
        board: { type: 'string', description: 'Id of a board in this workspace that documents the card.' }
      },
      ['phase', 'title']
    ),
    true
  ),
  tool(
    'update_card',
    'Change a roadmap card',
    "Change a card. Only the fields you give change. Give a phase to move it there. A card with a linked board moves on that board's kanban when its status changes." + REFUSES,
    obj(
      {
        card: str,
        title: txt(LIMITS.cardTitle),
        status,
        details: txt(LIMITS.details),
        proof: txt(LIMITS.proof),
        chips: chipsOf('Replaces the chips.'),
        phase: str,
        order: num,
        board: { type: 'string', description: 'Link a board in this workspace ("" to unlink).' }
      },
      ['card']
    ),
    true
  ),
  tool('delete_card', 'Delete a roadmap card', 'Delete a card for good. Prefer status "shelved" for dropped work.', obj({ card: str }, ['card']), true),
  tool('rename_roadmap', 'Rename the roadmap', "Change the roadmap's title." + REFUSES, obj({ title: txt(LIMITS.roadmapTitle) }, ['title']), true)
]

export const ROADMAP_TOOL_NAMES = new Set(ROADMAP_TOOLS.map((t) => t.name))

export const ROADMAP_INSTRUCTIONS =
  ' The workspace also has a Roadmap: folders hold projects, projects hold phases (columns), phases hold cards with a status. ' +
  'Call get_roadmap first; update existing cards (find_cards) rather than adding duplicates.'

/** What the tools need from the host. */
export interface RoadmapToolApi {
  read(): RoadmapDoc
  apply(op: Op, kind: Kind, id: string | null, data: Record<string, unknown> | null): Promise<string | null>
  /** A project's repo history, by project id. */
  history?(target: { project: string }, since?: string): Promise<unknown>
}

type Args = Record<string, unknown>

function opt(a: Args, key: string): string | null {
  const v = a[key]
  if (v === undefined || v === null) return null
  if (typeof v !== 'string') throw new RoadmapError(`${key} must be text.`)
  return v.length ? v : null
}

function need(a: Args, key: string): string {
  const v = opt(a, key)
  if (v === null) throw new RoadmapError(`${key} is required.`)
  return v
}

/** Copies the given agent fields onto stored field names: map(args, ['agentName', 'storedName'], ...). */
function map(a: Args, ...pairs: [string, string][]): Record<string, unknown> {
  const d: Record<string, unknown> = {}
  for (const [from, to] of pairs) if (a[from] !== undefined && a[from] !== null) d[to] = a[from]
  return d
}

/** Text fields each tool takes, with the most characters the roadmap keeps: [argument, most, what the message calls it]. */
type Fit = [string, number, string?]
const CARD_FIT: Fit[] = [['title', LIMITS.cardTitle], ['details', LIMITS.details], ['proof', LIMITS.proof]]
const PHASE_FIT: Fit[] = [['name', LIMITS.phaseName], ['when', LIMITS.when], ['note', LIMITS.phaseNote]]
const FOLDER_FIT: Fit[] = [['name', LIMITS.folderName]]
const PROJECT_FIT: Fit[] = [['name', LIMITS.projectName], ['label', LIMITS.label], ['description', LIMITS.description]]
const FIT: Record<string, Fit[]> = {
  add_card: CARD_FIT,
  update_card: CARD_FIT,
  add_phase: PHASE_FIT,
  update_phase: PHASE_FIT,
  add_folder: FOLDER_FIT,
  update_folder: FOLDER_FIT,
  add_project: PROJECT_FIT,
  update_project: PROJECT_FIT,
  rename_roadmap: [['title', LIMITS.roadmapTitle]]
}

/** The roadmap keeps text up to a limit; an agent is told when its text is longer, never given a shortened copy. */
function checkFit(name: string, a: Args): void {
  for (const [key, most, noun] of FIT[name] ?? []) {
    const v = a[key]
    if (typeof v === 'string' && v.trim().length > most) throw new RoadmapError(`${noun ?? key} is ${v.trim().length} characters; the most is ${most}. Shorten it and call ${name} again; nothing was changed.`)
  }
  if (name === 'add_card' || name === 'update_card') {
    const s = a.status
    if (s !== undefined && s !== null && !STATUSES.includes(s as never)) throw new RoadmapError(`Status must be one of: ${STATUSES.join(', ')}.`)
    const chips = a.chips
    if (Array.isArray(chips)) {
      for (const c of chips) if (typeof c === 'string' && c.trim().length > LIMITS.chip) throw new RoadmapError(`chip is ${c.trim().length} characters; the most is ${LIMITS.chip}. Shorten it and call ${name} again; nothing was changed.`)
      if (chips.filter((c) => typeof c === 'string' && c.trim()).length > LIMITS.chips) throw new RoadmapError(`A card has at most ${LIMITS.chips} chips; give fewer. Nothing was changed.`)
    }
  }
}

function phaseData(a: Args): Record<string, unknown> {
  const d = map(a, ['project', 'project'], ['name', 'name'], ['when', 'when'], ['note', 'note'], ['order', 'order'])
  const side = opt(a, 'side')
  if (side !== null) {
    if (side !== 'history' && side !== 'plan') throw new RoadmapError('side must be "history" or "plan".')
    d.future = side === 'plan'
  }
  return d
}

const cardData = (a: Args): Record<string, unknown> =>
  map(a, ['phase', 'phase'], ['title', 't'], ['status', 's'], ['details', 'd'], ['proof', 'tag'], ['chips', 'bag'], ['order', 'order'], ['board', 'board'])

const projectData = (a: Args): Record<string, unknown> =>
  map(a, ['name', 'name'], ['label', 'label'], ['description', 'desc'], ['repo', 'repo'], ['folder', 'group'], ['order', 'order'])

/** find_cards answers at most this many cards. */
const FIND_MAX = 50

const projectOut = (id: string, p: RoadmapProject): Record<string, unknown> => ({
  id,
  label: p.label || id.toUpperCase(),
  name: p.name,
  folder: p.group ?? '',
  description: p.desc ?? '',
  repo: p.repo ?? ''
})
const phaseOut = (id: string, p: RoadmapPhase): Record<string, unknown> => ({
  id,
  project: p.project,
  side: p.future ? 'plan' : 'history',
  when: p.when ?? '',
  name: p.name,
  note: p.note ?? ''
})
const cardOut = (id: string, c: RoadmapItem): Record<string, unknown> => ({
  id,
  phase: c.phase,
  title: c.t,
  status: c.s,
  details: c.d ?? '',
  proof: c.tag ?? '',
  chips: c.bag ?? [],
  ...(c.board ? { board: c.board } : {}),
  updated: c.updatedAt ?? ''
})

function statusCounts(items: { s: string }[]): Record<string, number> {
  const c: Record<string, number> = Object.fromEntries(STATUSES.map((s) => [s, 0]))
  for (const it of items) if (it.s in c) c[it.s]++
  return c
}

function overview(doc: RoadmapDoc): Record<string, unknown> {
  const withCounts = ([id, p]: [string, RoadmapProject]): Record<string, unknown> => ({
    ...projectOut(id, p),
    phases: Object.values(doc.phases).filter((ph) => ph?.project === id).length,
    cards: statusCounts(Object.values(doc.items).filter((it) => it?.project === id))
  })
  const folders = groupsOf(doc).map(([id, g]) => ({ id, name: g.name, projects: projectsIn(doc, id).map(withCounts) }))
  const loose = projectsIn(doc, null).map(withCounts)
  const out: Record<string, unknown> = { title: doc.title || DEFAULT_TITLE, folders }
  if (loose.length) out.ungroupedProjects = loose
  const total = Object.keys(doc.projects).length
  out.hint = !folders.length && !total ? 'No folders yet. Use add_folder, then add_project.' : !total ? 'No projects yet. Use add_project.' : 'Call get_roadmap with a project id for its phases and cards.'
  return out
}

/** Runs one roadmap tool and returns its text answer. Throws RoadmapError for problems the agent should read. */
export async function runRoadmapTool(name: string, a: Args, api: RoadmapToolApi): Promise<string> {
  const json = (v: unknown): string => JSON.stringify(v, null, 1)
  checkFit(name, a)
  const describe = (noun: 'folder' | 'project' | 'phase' | 'card', id: string | null): string => {
    const doc = api.read()
    if (!id) return json({ ok: true })
    if (noun === 'folder') return json({ ok: true, folder: { id, name: doc.groups[id]?.name } })
    if (noun === 'project') return json({ ok: true, project: projectOut(id, doc.projects[id]) })
    if (noun === 'phase') return json({ ok: true, phase: phaseOut(id, doc.phases[id]) })
    return json({ ok: true, card: cardOut(id, doc.items[id]) })
  }
  switch (name) {
    case 'get_roadmap': {
      const doc = api.read()
      const pid = opt(a, 'project')
      if (!pid) return json(overview(doc))
      const p = doc.projects[pid]
      if (!p) throw new RoadmapError(`There's no project "${pid}".`, 'not_found')
      const { past, future } = phasesOf(doc, pid)
      return json({
        project: projectOut(pid, p),
        phases: [...past, ...future].map(([id, ph]) => ({ ...phaseOut(id, ph), cards: itemsOf(doc, id).map(([cid, c]) => cardOut(cid, c)) }))
      })
    }
    case 'github_history': {
      if (!api.history) throw new RoadmapError("GitHub history isn't available here.")
      const pid = need(a, 'project')
      const since = opt(a, 'since') ?? undefined
      if (!api.read().projects[pid]) throw new RoadmapError(`There's no project "${pid}".`, 'not_found')
      return json(await api.history({ project: pid }, since))
    }
    case 'find_cards': {
      const doc = api.read()
      const words = (opt(a, 'query') ?? '').toLowerCase().split(/\s+/).filter(Boolean)
      const project = opt(a, 'project')
      const st = opt(a, 'status')
      const hit = (c: RoadmapItem): boolean => words.every((w) => `${c.t} ${c.d ?? ''} ${c.tag ?? ''}`.toLowerCase().includes(w))
      const found: Record<string, unknown>[] = Object.entries(doc.items)
        .filter(([, c]) => c && (!project || c.project === project) && (!st || c.s === st) && hit(c))
        .map(([id, c]) => ({ ...cardOut(id, c), project: c.project }))
      const shown = found.slice(0, FIND_MAX)
      return json({
        count: shown.length,
        ...(found.length > FIND_MAX ? { total: found.length, note: `Showing the first ${FIND_MAX} of ${found.length} cards. Narrow it with query, project or status to see the rest.` } : {}),
        cards: shown
      })
    }
    case 'add_folder':
      return describe('folder', await api.apply('set', 'groups', null, map(a, ['name', 'name'])))
    case 'update_folder':
      return describe('folder', await api.apply('update', 'groups', need(a, 'folder'), map(a, ['name', 'name'], ['order', 'order'])))
    case 'delete_folder':
      await api.apply('delete', 'groups', need(a, 'folder'), null)
      return 'Folder deleted.'
    case 'add_project': {
      const d = projectData(a)
      if (d.group === undefined) {
        const first = groupsOf(api.read())[0]
        if (first) d.group = first[0]
      }
      return describe('project', await api.apply('set', 'projects', null, d))
    }
    case 'update_project': {
      return describe('project', await api.apply('update', 'projects', need(a, 'project'), projectData(a)))
    }
    case 'delete_project':
      await api.apply('delete', 'projects', need(a, 'project'), null)
      return 'Project deleted.'
    case 'add_phase': {
      need(a, 'project')
      need(a, 'name')
      return describe('phase', await api.apply('set', 'phases', null, phaseData(a)))
    }
    case 'update_phase': {
      const id = need(a, 'phase')
      return describe('phase', await api.apply('update', 'phases', id, phaseData(a)))
    }
    case 'delete_phase': {
      const id = need(a, 'phase')
      await api.apply('delete', 'phases', id, null)
      return 'Phase deleted.'
    }
    case 'add_card': {
      need(a, 'phase')
      need(a, 'title')
      return describe('card', await api.apply('set', 'items', null, cardData(a)))
    }
    case 'update_card': {
      const id = need(a, 'card')
      return describe('card', await api.apply('update', 'items', id, cardData(a)))
    }
    case 'delete_card': {
      const id = need(a, 'card')
      await api.apply('delete', 'items', id, null)
      return 'Card deleted.'
    }
    case 'rename_roadmap':
      await api.apply('update', 'workspace', null, { title: need(a, 'title') })
      return 'Roadmap renamed.'
    default:
      throw new RoadmapError(`Unknown roadmap tool ${name}`)
  }
}