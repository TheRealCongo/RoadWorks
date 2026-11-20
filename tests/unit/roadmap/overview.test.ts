import { describe, expect, it } from 'vitest'
import type { Status } from '@shared/roadmap/model'
import { committed, doneShare, summarize, tally, todo, type OverviewPhase, type OverviewProject } from '@renderer/features/roadmap/overviewStats'

const phase = (id: string, future: boolean, statuses: Status[], when = ''): OverviewPhase => ({
  id,
  name: id.toUpperCase(),
  when,
  future,
  cards: statuses.map((s, i) => ({ id: `${id}-${i}`, s, t: `${id} card ${i}` }))
})

const project = (id: string, folder: string, past: OverviewPhase[], future: OverviewPhase[]): OverviewProject => ({
  key: `l:${id}`,
  sel: { kind: 'local', id },
  label: id.toUpperCase(),
  name: `Project ${id}`,
  folder,
  past,
  future
})

describe('roadmap overview', () => {
  it('leaves ideas and shelved cards out of committed work', () => {
    const t = tally([
      { id: 'a', s: 'done', t: '' },
      { id: 'b', s: 'open', t: '' },
      { id: 'c', s: 'idea', t: '' },
      { id: 'd', s: 'shelved', t: '' }
    ])
    expect(committed(t)).toBe(2)
    expect(todo(t)).toBe(1)
    expect(doneShare(t)).toBe(0.5)
    expect(doneShare(tally([]))).toBe(0)
  })

  it('totals every project and counts finished ones', () => {
    const o = summarize([
      project('a', 'Alex', [phase('a1', false, ['done', 'done'])], [phase('a2', true, ['plan', 'idea'])]),
      project('b', 'Maps', [phase('b1', false, ['done', 'shelved'])], []),
      project('c', 'Maps', [], [])
    ])
    expect(o.total.done).toBe(3)
    expect(o.total.plan).toBe(1)
    expect(o.finished).toBe(1)
  })

  it('takes the next plan phase that is not finished for Coming up', () => {
    const o = summarize([project('a', 'Alex', [phase('a1', false, ['open'])], [phase('a2', true, ['done']), phase('a3', true, ['plan'], 'Nov')])])
    expect(o.comingUp.map((c) => c.phase.phase.id)).toEqual(['a3'])
  })

  it('orders folders by work to do', () => {
    const o = summarize([
      project('a', 'Alex', [phase('a1', false, ['open'])], []),
      project('b', 'Maps', [phase('b1', false, ['open', 'plan', 'plan'])], [])
    ])
    expect(o.folders.map((f) => [f.name, todo(f.tally)])).toEqual([
      ['Maps', 3],
      ['Alex', 1]
    ])
  })

  it('lists open, then needs test, then planned cards from each current phase', () => {
    const o = summarize(
      [
        project('a', 'Alex', [phase('a1', false, ['done', 'plan', 'test'])], [phase('a2', true, ['open'])]),
        project('b', 'Maps', [], [phase('b1', true, ['plan', 'open', 'idea'])])
      ],
      3
    )
    expect(o.projects.map((p) => p.current?.id)).toEqual(['a1', 'b1'])
    expect(o.nextUp.map((n) => n.card.id)).toEqual(['b1-1', 'a1-2', 'a1-1'])
  })
})
