import { useEffect, useRef, useState } from 'react'
import { create } from 'zustand'
import { patchKit, type Kit, type KitMedia } from '@shared/distribution'
import type { AssetInfo } from '@shared/api'
import { newId } from '@shared/ids'
import { useWorkspace } from '../../store/workspace'
import { notify } from '../../store/notices'

const clean = (e: unknown): string => String((e as Error)?.message ?? e).replace(/^Error invoking remote method '[^']+': (\w*Error: )?/, '')
const SECTIONS = ['setup', 'info', 'discord', 'showcase', 'gif'] as const
const PROJECT_KEY = 'pb-dist-project'

/** The roadmap project whose release kit Distribution shows (remembered on this PC). */
export const useKitProject = create<{ id: string | null; choose(id: string): void }>((set) => ({
  id: (() => {
    try {
      return localStorage.getItem(PROJECT_KEY)
    } catch {
      return null
    }
  })(),
  choose(id) {
    set({ id })
    try {
      localStorage.setItem(PROJECT_KEY, id)
    } catch {
      // not important
    }
  }
}))

/** Merges one change into what's still waiting to be saved (sections merge, lists replace). */
function mergePatch(into: Record<string, unknown>, patch: Record<string, unknown>): Record<string, unknown> {
  const out = { ...into }
  for (const [k, v] of Object.entries(patch)) out[k] = (SECTIONS as readonly string[]).includes(k) && v && typeof v === 'object' ? { ...((out[k] as object) ?? {}), ...(v as object) } : v
  return out
}

/**
 * A project's kit: changes show at once and are saved half a second after the last one; an agent's
 * change (pb:dist.changed) replaces what's shown unless you're in the middle of editing.
 */
export function useKit(project: string | null): { kit: Kit | null; update(patch: Record<string, unknown>): void; flush(): Promise<Kit | null> } {
  const [kit, setKit] = useState<Kit | null>(null)
  const pending = useRef<Record<string, unknown>>({})
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const current = useRef<string | null>(project)
  current.current = project

  const save = async (): Promise<Kit | null> => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
    const p = current.current
    const patch = pending.current
    pending.current = {}
    if (!p || !Object.keys(patch).length) return null
    try {
      const saved = await window.pb.dist.change(p, patch)
      if (current.current === p && !Object.keys(pending.current).length) setKit(saved)
      return saved
    } catch (e) {
      notify('warn', clean(e))
      return null
    }
  }

  useEffect(() => {
    setKit(null)
    pending.current = {}
    if (!project) return
    let live = true
    window.pb.dist.get(project).then((k) => live && setKit(k), (e) => notify('warn', clean(e)))
    const off = window.pb.dist.onChanged((k) => {
      if (k.project === project && !Object.keys(pending.current).length) setKit(k)
    })
    return () => {
      live = false
      off()
      void save()
    }
  }, [project])

  return {
    kit,
    update(patch) {
      setKit((k) => (k ? patchKit(k, patch, new Date().toISOString()) : k))
      pending.current = mergePatch(pending.current, patch)
      if (timer.current) clearTimeout(timer.current)
      timer.current = setTimeout(() => void save(), 500)
    },
    flush: save
  }
}

/** Pictures and clips on a board (all of them, or one node), as kit media. */
export function mediaFromBoard(boardId: string, nodeId?: string): KitMedia[] {
  const b = useWorkspace.getState().boards[boardId]
  if (!b) return []
  return b.nodes
    .filter((n) => (!nodeId || n.id === nodeId) && (n.type === 'image' || n.type === 'video'))
    .map((n) => ({ n, a: (n.data as { asset?: AssetInfo | null; caption?: string }).asset }))
    .filter((x): x is { n: typeof x.n; a: AssetInfo } => !!x.a?.id)
    .map(({ n, a }) => ({
      id: `m-${newId()}`,
      asset: { id: a.id, ext: a.ext },
      kind: n.type === 'video' ? 'video' : 'image',
      name: a.name || `${b.title} picture`,
      source: `Board: ${b.title}`,
      caption: ((n.data as { caption?: string }).caption ?? '').slice(0, 300)
    }))
}

/** Picked files (testing screenshots, clips) as kit media. */
export function mediaFromAssets(assets: AssetInfo[], source: string): KitMedia[] {
  return assets
    .filter((a) => /^(png|jpe?g|gif|webp|bmp|mp4|webm|mov|m4v)$/i.test(a.ext))
    .map((a) => ({ id: `m-${newId()}`, asset: { id: a.id, ext: a.ext }, kind: /^(mp4|webm|mov|m4v)$/i.test(a.ext) ? 'video' : 'image', name: a.name, source, caption: '' }))
}

/** Adds media to a kit, skipping files it already has. */
export function withMedia(kit: Kit, add: KitMedia[]): KitMedia[] {
  const have = new Set(kit.media.map((m) => m.asset.id))
  return [...kit.media, ...add.filter((m) => !have.has(m.asset.id) && (have.add(m.asset.id), true))].slice(0, 200)
}

/** Boards that hold pictures or clips, with how many, the project's own boards first. */
export function boardsWithMedia(projectBoardId: string | undefined, linked: Set<string>): { id: string; title: string; count: number; related: boolean }[] {
  const s = useWorkspace.getState()
  const archived = new Set(s.meta?.archived ?? [])
  const under = (id: string): boolean => {
    let b = s.boards[id]
    for (let i = 0; b && i < 20; i++) {
      if (b.id === projectBoardId) return true
      b = b.parentBoardId ? s.boards[b.parentBoardId] : (undefined as never)
    }
    return false
  }
  return Object.values(s.boards)
    .filter((b) => !archived.has(b.id))
    .map((b) => ({ id: b.id, title: b.title, count: b.nodes.filter((n) => (n.type === 'image' || n.type === 'video') && (n.data as { asset?: unknown }).asset).length, related: under(b.id) || linked.has(b.id) }))
    .filter((b) => b.count > 0)
    .sort((a, b) => Number(b.related) - Number(a.related) || a.title.localeCompare(b.title))
}
