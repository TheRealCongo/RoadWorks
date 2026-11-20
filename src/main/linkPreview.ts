import { net } from 'electron'
import type { LinkPreview } from '../shared/api'

const cache = new Map<string, LinkPreview>()

function decode(s: string): string {
  return s
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .trim()
}

function meta(html: string, keys: string[]): string | undefined {
  for (const k of keys) {
    const re1 = new RegExp(`<meta[^>]+(?:property|name)=["']${k}["'][^>]*content=["']([^"']*)["']`, 'i')
    const re2 = new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]*(?:property|name)=["']${k}["']`, 'i')
    const m = html.match(re1) ?? html.match(re2)
    if (m && m[1]) return decode(m[1])
  }
  return undefined
}

function abs(base: string, href: string | undefined): string | undefined {
  if (!href) return undefined
  try {
    return new URL(href, base).toString()
  } catch {
    return undefined
  }
}

/** Parses Open Graph / basic metadata out of an HTML page. Exported for tests. */
export function parsePreview(url: string, html: string): LinkPreview {
  const title = meta(html, ['og:title', 'twitter:title']) ?? decode(html.match(/<title[^>]*>([^<]*)<\/title>/i)?.[1] ?? '')
  const iconHref =
    html.match(/<link[^>]+rel=["'](?:shortcut )?icon["'][^>]*href=["']([^"']+)["']/i)?.[1] ??
    html.match(/<link[^>]+href=["']([^"']+)["'][^>]*rel=["'](?:shortcut )?icon["']/i)?.[1]
  return {
    url,
    title: title || undefined,
    description: meta(html, ['og:description', 'twitter:description', 'description']),
    image: abs(url, meta(html, ['og:image', 'twitter:image'])),
    siteName: meta(html, ['og:site_name']),
    favicon: abs(url, iconHref ?? '/favicon.ico')
  }
}

export async function fetchPreview(url: string): Promise<LinkPreview> {
  const hit = cache.get(url)
  if (hit) return hit
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return { url }
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return { url }
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), 8000)
  try {
    const res = await net.fetch(url, {
      signal: ctrl.signal,
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) RoadWorks/0.1', Accept: 'text/html,*/*' }
    })
    const type = res.headers.get('content-type') ?? ''
    if (!type.includes('html')) {
      const p: LinkPreview = { url, title: decodeURIComponent(parsed.pathname.split('/').pop() || parsed.hostname) }
      cache.set(url, p)
      return p
    }
    const text = (await res.text()).slice(0, 400_000)
    const p = parsePreview(res.url || url, text)
    p.url = url
    cache.set(url, p)
    return p
  } catch {
    return { url, title: parsed.hostname }
  } finally {
    clearTimeout(timer)
  }
}
