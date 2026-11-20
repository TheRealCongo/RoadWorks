import { useMemo } from 'react'
import { committed, doneShare, summarize, todo, type OverviewProject, type PhaseSummary, type ProjectSummary } from './overviewStats'

const pct = (share: number): string => `${Math.round(share * 100)}%`
const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`

function Stat({ label, value, sub, share }: { label: string; value: string; sub: string; share?: number }): JSX.Element {
  return (
    <div className="rm-ov-stat">
      <span className="rm-ov-stat-label">{label}</span>
      <span className="rm-ov-stat-value">{value}</span>
      <span className="rm-ov-stat-sub">{sub}</span>
      {share !== undefined && (
        <span className="rm-ov-meter" aria-hidden>
          <b style={{ width: pct(share) }} />
        </span>
      )}
    </div>
  )
}

/** One project's phases as a bar: each segment is a phase sized by its cards and filled by how many are done. */
function PhaseBar({ p }: { p: ProjectSummary }): JSX.Element {
  const seg = ({ phase, tally }: PhaseSummary): JSX.Element => (
    <span key={phase.id} style={{ flexGrow: Math.max(1, committed(tally)) }} title={`${phase.name}${phase.when ? ` (${phase.when})` : ''}: ${tally.done} of ${committed(tally)} done`}>
      <b style={{ width: pct(doneShare(tally)) }} />
    </span>
  )
  const past = p.phases.filter((x) => !x.phase.future)
  const future = p.phases.filter((x) => x.phase.future)
  return (
    <span className="rm-ov-bar">
      {past.map(seg)}
      {past.length > 0 && future.length > 0 && <i className="rm-ov-today" title="Today" />}
      {future.map(seg)}
    </span>
  )
}

function projectLine(p: ProjectSummary): string {
  const t = p.tally
  if (!committed(t)) return p.phases.length ? 'no committed cards yet' : 'no phases yet'
  if (!todo(t) && !t.test) return `complete · ${plural(t.done, 'card')} done`
  const parts = [`${pct(doneShare(t))}`, `${t.done}/${committed(t)} done`]
  if (t.open) parts.push(`${t.open} open`)
  if (t.test) parts.push(`${t.test} to test`)
  if (p.current) parts.push(`now: ${p.current.name}`)
  return parts.join('  ·  ')
}

/** The Overview tab: every project in the roadmap at a glance. Clicking a row opens that project or card. */
export function RoadmapOverview({
  title,
  projects,
  onOpenProject,
  onOpenCard
}: {
  title: string
  projects: OverviewProject[]
  onOpenProject(p: OverviewProject): void
  onOpenCard(p: OverviewProject, cardId: string): void
}): JSX.Element {
  const o = useMemo(() => summarize(projects), [projects])
  const t = o.total
  const date = new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })

  return (
    <div className="rm-ov">
      <section className="rm-intro">
        <h1>Overview</h1>
        <p className="rm-desc">
          Every project in {title}, as of {date}. Click a project or card to open it.
        </p>
      </section>

      {!projects.length ? (
        <p className="rm-notice">No projects yet. Open a folder above and choose + New project.</p>
      ) : (
        <>
          <div className="rm-ov-stats">
            <Stat label="Projects" value={String(projects.length)} sub={`${o.finished} finished`} />
            <Stat label="To do" value={String(todo(t))} sub={`${t.open} open · ${t.plan} planned`} />
            <Stat label="Complete" value={pct(doneShare(t))} sub={`${t.done} of ${plural(committed(t), 'card')} done`} share={doneShare(t)} />
            <Stat label="Needs test" value={String(t.test)} sub={`${plural(t.idea, 'idea')} · ${t.shelved} shelved`} />
          </div>

          {o.comingUp.length > 0 && (
            <section className="rm-ov-section">
              <h2>Coming up</h2>
              {o.comingUp.map(({ project, phase }) => (
                <button key={project.key} className="rm-ov-row rm-ov-next" onClick={() => onOpenProject(project)}>
                  <i className="rm-ov-diamond" aria-hidden />
                  <span className="rm-ov-when">{phase.phase.when || 'No date'}</span>
                  <span className="rm-ov-main">
                    {phase.phase.name} <span className="rm-ov-dim">· {project.label} {project.name}</span>
                  </span>
                  <span className="rm-ov-dim">{plural(todo(phase.tally) + phase.tally.test, 'card')} left</span>
                </button>
              ))}
            </section>
          )}

          <section className="rm-ov-section">
            <h2>Projects</h2>
            {o.projects.map((p) => (
              <button key={p.project.key} className="rm-ov-row rm-ov-project" onClick={() => onOpenProject(p.project)}>
                <span className="rm-ov-main">
                  <b>{p.project.label}</b> {p.project.name}
                  <span className="rm-ov-dim"> · {p.project.folder}</span>
                </span>
                <PhaseBar p={p} />
                <span className="rm-ov-dim">{projectLine(p)}</span>
              </button>
            ))}
          </section>

          <div className="rm-ov-cols">
            <section className="rm-ov-section">
              <h2>Work by folder</h2>
              {o.folders.map((f) => (
                <div key={f.name} className="rm-ov-row rm-ov-folder">
                  <b>{f.name}</b>
                  <span className="rm-ov-dim">
                    {todo(f.tally)} to do · {f.tally.test} to test across {plural(f.projects, 'project')}
                    {committed(f.tally) > 0 && ` · ${pct(doneShare(f.tally))} done`}
                  </span>
                </div>
              ))}
            </section>
            <section className="rm-ov-section">
              <h2>Next up</h2>
              {!o.nextUp.length && <p className="rm-ov-dim">Nothing open, planned or waiting on a test.</p>}
              {o.nextUp.map(({ project, phase, card }) => (
                <button key={`${project.key}:${card.id}`} className="rm-ov-row rm-ov-card" onClick={() => onOpenCard(project, card.id)}>
                  <span className={`rm-pip s-${card.s}`} />
                  <span className="rm-ov-main">{card.t}</span>
                  <span className="rm-ov-dim">
                    {project.label} · {phase.name}
                  </span>
                </button>
              ))}
            </section>
          </div>
        </>
      )}
    </div>
  )
}
