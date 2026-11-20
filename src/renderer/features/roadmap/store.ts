import { create } from 'zustand'
import type { RoadmapState } from '@shared/api'
import type { Kind, Op } from '@shared/roadmap/model'
import { notify } from '../../store/notices'
import type { ScrollMode } from './autoScroll'

/** What the Roadmap view shows: one project, or the Overview of all of them. */
export type RoadmapSelection = { kind: 'local'; id: string } | { kind: 'overview' } | null

interface RoadmapStore {
  roadmap: RoadmapState | null
  selection: RoadmapSelection
  /** The last project shown (not the Overview): where the ROADMAP page tab goes back to. */
  lastProject: RoadmapSelection
  hidden: Set<string>
  /** Phases folded down to a slim strip (this person's view only). */
  collapsed: Set<string>
  /** How long phases move on their own (this person's view only). */
  scrollMode: ScrollMode
  /** A card to bring into view and flash once (from the Overview). */
  highlight: string | null
  setHighlight(cardId: string | null): void
  select(s: RoadmapSelection): void
  toggleHidden(status: string): void
  toggleCollapsed(phaseId: string): void
  setScrollMode(m: ScrollMode): void
  /** One change through main (validated there). Shows the problem and resolves false when it is refused. */
  apply(op: Op, kind: Kind, id: string | null, data: Record<string, unknown> | null, ok?: string): Promise<string | null | false>
}

const SEL_KEY = 'pb-roadmap-selection'
const LAST_KEY = 'pb-roadmap-last-project'
const isSel = (kinds: string[]) => (v: unknown): boolean => !!v && typeof v === 'object' && kinds.includes(String((v as { kind?: string }).kind))
const COLLAPSED_KEY = 'pb-roadmap-collapsed'
const SCROLL_KEY = 'pb-roadmap-scroll'

function saved<T>(key: string, fallback: T, ok: (v: unknown) => boolean): T {
  try {
    const v = JSON.parse(localStorage.getItem(key) ?? 'null')
    return ok(v) ? (v as T) : fallback
  } catch {
    return fallback
  }
}

function keep(key: string, v: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(v))
  } catch {
    // not important
  }
}

export const useRoadmap = create<RoadmapStore>((set) => ({
  roadmap: null,
  selection: saved<RoadmapSelection>(SEL_KEY, null, isSel(['local', 'overview'])),
  lastProject: saved<RoadmapSelection>(LAST_KEY, null, isSel(['local'])),
  hidden: new Set(),
  collapsed: new Set(saved<string[]>(COLLAPSED_KEY, [], (v) => Array.isArray(v) && v.every((x) => typeof x === 'string'))),
  scrollMode: saved<ScrollMode>(SCROLL_KEY, 'teleprompter', (v) => v === 'off' || v === 'teleprompter' || v === 'carousel'),
  highlight: null,
  setHighlight(cardId) {
    set({ highlight: cardId })
  },
  select(s) {
    set({ selection: s })
    keep(SEL_KEY, s)
    if (s && s.kind !== 'overview') {
      set({ lastProject: s })
      keep(LAST_KEY, s)
    }
  },
  toggleCollapsed(phaseId) {
    set((st) => {
      const c = new Set(st.collapsed)
      if (c.has(phaseId)) c.delete(phaseId)
      else c.add(phaseId)
      keep(COLLAPSED_KEY, [...c].slice(-500))
      return { collapsed: c }
    })
  },
  setScrollMode(m) {
    set({ scrollMode: m })
    keep(SCROLL_KEY, m)
  },
  toggleHidden(status) {
    set((st) => {
      const h = new Set(st.hidden)
      if (h.has(status)) h.delete(status)
      else h.add(status)
      return { hidden: h }
    })
  },
  async apply(op, kind, id, data, ok) {
    try {
      const r = await window.pb.roadmap.apply(op, kind, id, data)
      if (ok) notify('ok', ok)
      return r
    } catch (e) {
      notify('warn', String((e as Error).message).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''))
      return false
    }
  }
}))

let started = false

/** Loads the roadmap once, then follows main's change events. */
export function startRoadmapSync(): void {
  if (started) return
  started = true
  window.pb.roadmap.onChange((s) => useRoadmap.setState({ roadmap: s }))
  void window.pb.roadmap.get().then((s) => useRoadmap.setState({ roadmap: s }))
}

/** After opening another workspace: read its roadmap. */
export function reloadRoadmap(): void {
  void window.pb.roadmap.get().then((s) => useRoadmap.setState({ roadmap: s }))
}
