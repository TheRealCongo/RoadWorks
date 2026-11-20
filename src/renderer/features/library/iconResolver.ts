import { setIconResolver } from './refs'

/** Built-in icon SVGs, fetched from main once and kept as data: URLs. */
const cache = new Map<string, string | null>()
const pending = new Map<string, Promise<string | null>>()
let notifyTimer: ReturnType<typeof setTimeout> | null = null

const key = (set: string, name: string, color?: string): string => `${set}:${name}:${color ?? ''}`

export function svgDataUrl(svg: string): string {
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
}

/** Fetches (once) and caches an icon's data URL. White by default so it reads on dark boards. */
export function loadIcon(set: string, name: string, color = '#e8eaee'): Promise<string | null> {
  const k = key(set, name, color)
  if (cache.has(k)) return Promise.resolve(cache.get(k) ?? null)
  const p = pending.get(k)
  if (p) return p
  const req = window.pb.library
    .iconSvg(set, name, color)
    .then((svg) => {
      const url = svg ? svgDataUrl(svg) : null
      cache.set(k, url)
      pending.delete(k)
      scheduleNotify()
      return url
    })
    .catch(() => {
      cache.set(k, null)
      pending.delete(k)
      return null
    })
  pending.set(k, req)
  return req
}

/** Synchronous lookup for render: returns null and starts loading when not cached yet. */
export function iconUrl(set: string, name: string, color?: string): string | null {
  const k = key(set, name, color ?? '#e8eaee')
  if (cache.has(k)) return cache.get(k) ?? null
  void loadIcon(set, name, color)
  return null
}

function resolver(set: string, name: string): string | null {
  return iconUrl(set, name)
}

function scheduleNotify(): void {
  if (notifyTimer) return
  notifyTimer = setTimeout(() => {
    notifyTimer = null
    // Re-installing the resolver tells every stamp and icon view to re-render.
    setIconResolver(resolver)
  }, 30)
}

export function installIconResolver(): void {
  setIconResolver(resolver)
}
