import { STATUSES, type Status } from '@shared/roadmap/model'
import type { RoadmapSelection } from './store'

/**
 * The numbers behind the Overview tab: one pass over every project the Roadmap shows. Ideas and shelved cards
 * are not committed work, so they stay out of "done" and "to do".
 */

export interface OverviewCard {
  id: string
  s: Status
  t: string
}
export interface OverviewPhase {
  id: string
  name: string
  when: string
  future: boolean
  cards: OverviewCard[]
}
export interface OverviewProject {
  /** Unique, for React keys. */
  key: string
  sel: Exclude<RoadmapSelection, null | { kind: 'overview' }>
  label: string
  name: string
  folder: string
  past: OverviewPhase[]
  future: OverviewPhase[]
}

export type Tally = Record<Status, number>

export interface PhaseSummary {
  phase: OverviewPhase
  tally: Tally
}
export interface ProjectSummary {
  project: OverviewProject
  tally: Tally
  /** History first, then plans, in timeline order. */
  phases: PhaseSummary[]
  /** The first phase in timeline order that still has open or planned cards. */
  current: OverviewPhase | null
}
export interface FolderSummary {
  name: string
  projects: number
  tally: Tally
}
export interface NextCard {
  project: OverviewProject
  phase: OverviewPhase
  card: OverviewCard
}
export interface Overview {
  total: Tally
  projects: ProjectSummary[]
  /** Projects with committed cards that are all done. */
  finished: number
  /** Per project, the first plan phase (right of TODAY) that is not finished yet. */
  comingUp: { project: OverviewProject; phase: PhaseSummary }[]
  /** Most to do first. */
  folders: FolderSummary[]
  /** Open, then needs test, then planned cards from each project's current phase. */
  nextUp: NextCard[]
}

export function tally(cards: OverviewCard[]): Tally {
  const t = Object.fromEntries(STATUSES.map((s) => [s, 0])) as Tally
  for (const c of cards) t[c.s]++
  return t
}

const add = (a: Tally, b: Tally): Tally => Object.fromEntries(STATUSES.map((s) => [s, a[s] + b[s]])) as Tally

/** Cards somebody has committed to: everything except ideas and shelved. */
export const committed = (t: Tally): number => t.done + t.test + t.open + t.plan
export const todo = (t: Tally): number => t.open + t.plan
export const doneShare = (t: Tally): number => (committed(t) ? t.done / committed(t) : 0)

const NEXT_RANK: Partial<Record<Status, number>> = { open: 0, test: 1, plan: 2 }

export function summarize(projects: OverviewProject[], nextUpLimit = 12): Overview {
  let total = tally([])
  const folders = new Map<string, FolderSummary>()
  const comingUp: Overview['comingUp'] = []
  const next: (NextCard & { rank: number; seq: number })[] = []
  const summaries = projects.map((project): ProjectSummary => {
    const phases = [...project.past, ...project.future].map((phase) => ({ phase, tally: tally(phase.cards) }))
    const t = phases.reduce((acc, p) => add(acc, p.tally), tally([]))
    total = add(total, t)
    const f = folders.get(project.folder) ?? { name: project.folder, projects: 0, tally: tally([]) }
    folders.set(project.folder, { ...f, projects: f.projects + 1, tally: add(f.tally, t) })
    const upcoming = phases.find((p) => p.phase.future && committed(p.tally) > p.tally.done)
    if (upcoming) comingUp.push({ project, phase: upcoming })
    const current = phases.find((p) => todo(p.tally) > 0)?.phase ?? null
    for (const card of current?.cards ?? []) {
      const rank = NEXT_RANK[card.s]
      if (rank !== undefined) next.push({ project, phase: current!, card, rank, seq: next.length })
    }
    return { project, tally: t, phases, current }
  })
  return {
    total,
    projects: summaries,
    finished: summaries.filter((p) => committed(p.tally) > 0 && p.tally.done === committed(p.tally)).length,
    comingUp,
    folders: [...folders.values()].sort((a, b) => todo(b.tally) - todo(a.tally) || a.name.localeCompare(b.name)),
    nextUp: next
      .sort((a, b) => a.rank - b.rank || a.seq - b.seq)
      .slice(0, nextUpLimit)
      .map(({ project, phase, card }) => ({ project, phase, card }))
  }
}
