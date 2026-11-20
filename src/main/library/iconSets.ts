import { app } from 'electron'
import { promises as fsp } from 'fs'
import { join } from 'path'
import { getIconData, iconToHTML, iconToSVG } from '@iconify/utils'
import MiniSearch from 'minisearch'
import type { IconifyInfo, IconifyJSON } from '@iconify/types'

export const ICON_SETS = ['lucide', 'tabler', 'mdi', 'pixelarticons', 'game-icons', 'fluent-emoji-flat'] as const
export type IconSetId = (typeof ICON_SETS)[number]

export interface SetInfo {
  id: string
  name: string
  total: number
  license: { title: string; spdx: string }
  author: { name: string; url: string }
}

export interface IconSearchHit {
  set: string
  name: string
}

interface LoadedSet {
  data: IconifyJSON
  info: SetInfo
  index: MiniSearch<{ id: string; name: string; terms: string }> | null
}

const cache = new Map<string, Promise<LoadedSet>>()

function iconsDir(): string {
  return app.isPackaged ? join(process.resourcesPath, 'icons') : join(__dirname, '../../resources/icons')
}

/** Node modules fallback for dev before `resources/icons` has been copied. */
function nodeModulesDir(): string {
  return join(__dirname, '../../node_modules/@iconify-json')
}

function toInfo(id: string, data: IconifyJSON): SetInfo {
  const info: IconifyInfo | undefined = data.info
  return {
    id,
    name: info?.name ?? id,
    total: info?.total ?? Object.keys(data.icons ?? {}).length,
    license: { title: info?.license?.title ?? '', spdx: info?.license?.spdx ?? '' },
    author: { name: info?.author?.name ?? '', url: info?.author?.url ?? '' }
  }
}

async function readSet(id: string): Promise<IconifyJSON> {
  const resPath = join(iconsDir(), `${id}.json`)
  try {
    return JSON.parse(await fsp.readFile(resPath, 'utf8')) as IconifyJSON
  } catch {
    // Dev fallback: read the node_modules package directly.
    const icons = JSON.parse(await fsp.readFile(join(nodeModulesDir(), id, 'icons.json'), 'utf8')) as IconifyJSON
    try {
      const info = JSON.parse(await fsp.readFile(join(nodeModulesDir(), id, 'info.json'), 'utf8')) as IconifyInfo
      icons.info = info
    } catch {
      // keep the set without attribution
    }
    return icons
  }
}

function loadSet(id: string): Promise<LoadedSet> {
  const hit = cache.get(id)
  if (hit) return hit
  const p = readSet(id).then((data) => ({ data, info: toInfo(id, data), index: null }))
  cache.set(id, p)
  return p
}

async function indexFor(set: LoadedSet): Promise<MiniSearch<{ id: string; name: string; terms: string }>> {
  if (set.index) return set.index
  const data = set.data
  const aliases = data.aliases ?? {}
  const byParent = new Map<string, string[]>()
  for (const [alias, def] of Object.entries(aliases)) {
    if (def && typeof def.parent === 'string') {
      const list = byParent.get(def.parent)
      if (list) list.push(alias)
      else byParent.set(def.parent, [alias])
    }
  }
  const docs: { id: string; name: string; terms: string }[] = Object.keys(data.icons ?? {}).map((name) => {
    const terms = [name, ...(byParent.get(name) ?? [])]
    if (data.categories) {
      for (const [cat, names] of Object.entries(data.categories)) {
        if (Array.isArray(names) && names.includes(name)) terms.push(cat)
      }
    }
    return { id: name, name, terms: terms.join(' ') }
  })
  const index = new MiniSearch<{ id: string; name: string; terms: string }>({ fields: ['name', 'terms'], storeFields: ['name'] })
  index.addAll(docs)
  set.index = index
  return index
}

/** Lists the built-in icon sets with their attribution, loaded lazily. */
export async function listSets(): Promise<SetInfo[]> {
  const sets = await Promise.all(ICON_SETS.map((id) => loadSet(id)))
  return sets.map((s) => s.info)
}

/**
 * Renders an icon as an SVG string. `currentColor` is replaced when `color` is given.
 * Returns null for an unknown icon.
 */
export async function iconSvg(set: string, name: string, color?: string): Promise<string | null> {
  const loaded = await loadSet(set)
  const icon = getIconData(loaded.data, name)
  if (!icon) return null
  const built = iconToSVG(icon, { width: 'auto', height: 'auto' })
  let svg = iconToHTML(built.body, built.attributes)
  if (color) svg = svg.replace(/currentColor/g, color)
  return svg
}

/**
 * Lists or searches icons. An empty query lists icons sorted by name; a non-empty query
 * runs the set's MiniSearch index (built on first search) over names, aliases and categories.
 * Without `opts.set`, all sets are searched.
 */
export async function searchIcons(q: string, opts?: { set?: string; limit?: number }): Promise<IconSearchHit[]> {
  const query = q.trim().toLowerCase()
  const setIds = opts?.set ? [opts.set] : [...ICON_SETS]
  const limit = opts?.limit

  const results: { hit: IconSearchHit; score: number; name: string }[] = []
  for (const id of setIds) {
    const set = await loadSet(id)
    if (!query) {
      for (const name of Object.keys(set.data.icons ?? {})) {
        results.push({ hit: { set: id, name }, score: 0, name: name.toLowerCase() })
      }
      continue
    }
    const index = await indexFor(set)
    for (const r of index.search(query, { prefix: true, fuzzy: 0.2 })) {
      const name = String(r.id)
      results.push({ hit: { set: id, name }, score: r.score, name: name.toLowerCase() })
    }
  }

  if (!query) results.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
  else results.sort((a, b) => b.score - a.score || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
  const sliced = limit === undefined ? results : results.slice(0, limit)
  return sliced.map((r) => r.hit)
}
