import { net } from 'electron'
import type { AssetInfo, VideoMeta } from '../shared/api'
import { parseVideoUrl, type VideoRef } from '../shared/video'
import { fetchPreview } from './linkPreview'
import { state } from './state'

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) RoadWorks/0.1'

function withTimeout(url: string): { controller: AbortController; timer: ReturnType<typeof setTimeout> } {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 8000)
  return { controller, timer }
}

async function fetchJson(url: string): Promise<Record<string, unknown> | null> {
  const { controller, timer } = withTimeout(url)
  try {
    const res = await net.fetch(url, { signal: controller.signal, headers: { 'User-Agent': UA, Accept: 'application/json' } })
    if (!res.ok) return null
    return (await res.json()) as Record<string, unknown>
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

function oembedEndpoint(ref: VideoRef): string | null {
  const u = encodeURIComponent(ref.watchUrl)
  switch (ref.provider) {
    case 'youtube':
      return `https://www.youtube.com/oembed?url=${u}&format=json`
    case 'vimeo':
      return `https://vimeo.com/api/oembed.json?url=${u}`
    case 'dailymotion':
      return `https://www.dailymotion.com/services/oembed?url=${u}`
    default:
      return null
  }
}

function extOfContentType(ct: string | null): string {
  const c = (ct ?? '').toLowerCase()
  if (c.includes('webp')) return 'webp'
  if (c.includes('png')) return 'png'
  if (c.includes('gif')) return 'gif'
  return 'jpg'
}

/** Downloads an image URL into the workspace asset store. Returns null on any failure. */
async function importThumb(url: string): Promise<AssetInfo | null> {
  const store = state.store
  if (!store) return null
  const { controller, timer } = withTimeout(url)
  try {
    const res = await net.fetch(url, { signal: controller.signal, headers: { 'User-Agent': UA } })
    if (!res.ok) return null
    const buf = new Uint8Array(await res.arrayBuffer())
    if (buf.byteLength === 0) return null
    const ext = extOfContentType(res.headers.get('content-type'))
    return await store.assets.importBytes(buf, `thumbnail.${ext}`)
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Fetches title, channel and an imported thumbnail for a video URL. Network failures
 * never throw; the function returns whatever it could get.
 */
export async function fetchVideoMeta(url: string): Promise<VideoMeta> {
  const ref = parseVideoUrl(url)
  if (!ref) return { thumb: null }

  if (ref.provider === 'youtube' || ref.provider === 'vimeo' || ref.provider === 'dailymotion') {
    const endpoint = oembedEndpoint(ref)
    if (endpoint) {
      const data = await fetchJson(endpoint)
      if (data) {
        const title = typeof data.title === 'string' ? data.title : undefined
        const channel = typeof data.author_name === 'string' ? data.author_name : undefined
        const thumbUrl = typeof data.thumbnail_url === 'string' ? data.thumbnail_url : ref.thumbUrl
        const thumb = thumbUrl ? await importThumb(thumbUrl) : null
        return { title, channel, thumb }
      }
    }
    const thumb = ref.thumbUrl ? await importThumb(ref.thumbUrl) : null
    return { thumb }
  }

  if (ref.provider === 'twitch' || ref.provider === 'streamable') {
    const p = await fetchPreview(url)
    const thumb = p.image ? await importThumb(p.image) : null
    return { title: p.title, channel: p.siteName, thumb }
  }

  return { thumb: null }
}
