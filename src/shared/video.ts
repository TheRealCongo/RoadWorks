/** Pure URL parsing and timestamp helpers for video links. No DOM or Electron imports. */

export type VideoProvider = 'youtube' | 'vimeo' | 'twitch' | 'streamable' | 'dailymotion' | 'direct'

export interface VideoRef {
  provider: VideoProvider
  videoId?: string
  listId?: string
  start?: number
  /** Canonical page URL. */
  watchUrl: string
  /** iframe src (no embed for twitch); for 'direct' the file URL itself. */
  embedUrl?: string
  /** youtube: https://i.ytimg.com/vi/<id>/hqdefault.jpg */
  thumbUrl?: string
}

const YT_HOST = /(^|\.)(youtube(-nocookie)?)\.com$/
const VIMEO_HOST = /(^|\.)vimeo\.com$/
const DAILYMOTION_HOST = /(^|\.)dailymotion\.com$/
const STREAMABLE_HOST = /(^|\.)streamable\.com$/
const TWITCH_HOST = /(^|\.)twitch\.tv$/
const DIRECT_EXT = /\.(mp4|webm|ogv|mov|m4v)$/

function isHttp(u: URL): boolean {
  return u.protocol === 'http:' || u.protocol === 'https:'
}

/**
 * Parses a timestamp string into whole seconds.
 * Accepts "90", "1:30", "1:02:03", "1h2m3s", "2m", "45s".
 */
export function parseTimestamp(s: string): number | null {
  const t = s.trim()
  if (!t) return null
  if (/^\d+(:\d{1,2}){0,2}$/.test(t)) {
    const parts = t.split(':').map(Number)
    if (parts.length > 3) return null
    let sec = 0
    for (const p of parts) sec = sec * 60 + p
    return Number.isFinite(sec) ? sec : null
  }
  if (/[hms]/i.test(t) && /^(\d+h)?(\d+m)?(\d+s)?$/i.test(t)) {
    const h = /(\d+)h/i.exec(t)
    const m = /(\d+)m/i.exec(t)
    const s = /(\d+)s/i.exec(t)
    if (!h && !m && !s) return null
    return (h ? Number(h[1]) * 3600 : 0) + (m ? Number(m[1]) * 60 : 0) + (s ? Number(s[1]) : 0)
  }
  if (/^\d+(\.\d+)?$/.test(t)) {
    const n = Number(t)
    return Number.isFinite(n) ? Math.round(n) : null
  }
  return null
}

/** 75 -> "1:15", 3723 -> "1:02:03". */
export function formatTimestamp(sec: number): string {
  const s = Math.max(0, Math.round(sec))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const r = s % 60
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`
  return `${m}:${String(r).padStart(2, '0')}`
}

/** The provider's public URL that opens at `sec`. */
export function withTimestamp(ref: VideoRef, sec: number): string {
  const t = Math.max(0, Math.round(sec))
  switch (ref.provider) {
    case 'youtube': {
      if (!ref.videoId) return ref.watchUrl
      const base = `https://www.youtube.com/watch?v=${ref.videoId}&t=${t}s`
      return ref.listId ? `${base}&list=${ref.listId}` : base
    }
    case 'vimeo':
      return `https://vimeo.com/${ref.videoId}#t=${t}s`
    case 'dailymotion':
      return `https://www.dailymotion.com/video/${ref.videoId}?start=${t}`
    case 'streamable':
      return `https://streamable.com/${ref.videoId}?t=${t}`
    case 'twitch':
    case 'direct':
      return ref.watchUrl
  }
}

/** iframe src for a ref, optionally overriding the start time (re-embeds at that time). */
export function embedUrlFor(ref: VideoRef, startAt?: number): string | undefined {
  if (!ref.embedUrl) return undefined
  if (ref.provider === 'direct') return ref.embedUrl
  if (ref.provider === 'youtube' && ref.videoId) {
    const s = Math.max(0, Math.round(startAt ?? ref.start ?? 0))
    return `https://www.youtube-nocookie.com/embed/${ref.videoId}?enablejsapi=1&rel=0&start=${s}`
  }
  if (ref.provider === 'vimeo' && ref.videoId) {
    const s = Math.max(0, Math.round(startAt ?? ref.start ?? 0))
    return `https://player.vimeo.com/video/${ref.videoId}?api=1#t=${s}s`
  }
  return ref.embedUrl
}

function ytStart(u: URL): number | undefined {
  const candidates: string[] = []
  const t = u.searchParams.get('t')
  if (t) candidates.push(t)
  const start = u.searchParams.get('start')
  if (start) candidates.push(start)
  if (u.hash) {
    const m = /[?&#]t=([^&]+)/i.exec(u.hash)
    if (m) candidates.push(decodeURIComponent(m[1]))
  }
  for (const c of candidates) {
    const s = parseTimestamp(c)
    if (s !== null) return s
  }
  return undefined
}

function parseYoutube(u: URL): VideoRef | null {
  const host = u.hostname.toLowerCase()
  const start = ytStart(u)
  const seg = u.pathname.split('/').filter(Boolean)
  let videoId: string | undefined
  let listId: string | undefined
  if (host === 'youtu.be' || host === 'www.youtu.be') {
    if (!seg[0]) return null
    videoId = seg[0]
  } else {
    const head = (seg[0] ?? '').toLowerCase()
    if (head === 'watch') {
      videoId = u.searchParams.get('v') ?? undefined
      listId = u.searchParams.get('list') ?? undefined
      if (!videoId && !listId) return null
    } else if (head === 'playlist') {
      listId = u.searchParams.get('list') ?? undefined
      if (!listId) return null
    } else if (head === 'shorts' || head === 'live' || head === 'embed') {
      if (!seg[1]) return null
      videoId = seg[1]
    } else {
      return null
    }
  }
  const watchUrl =
    listId && !videoId
      ? `https://www.youtube.com/playlist?list=${listId}`
      : `https://www.youtube.com/watch?v=${videoId}${listId ? `&list=${listId}` : ''}`
  const embedUrl = videoId
    ? `https://www.youtube-nocookie.com/embed/${videoId}?enablejsapi=1&rel=0&start=${start ?? 0}`
    : `https://www.youtube-nocookie.com/embed/videoseries?list=${listId}`
  const ref: VideoRef = { provider: 'youtube', watchUrl, embedUrl }
  if (videoId) {
    ref.videoId = videoId
    ref.thumbUrl = `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`
  }
  if (listId) ref.listId = listId
  if (start !== undefined) ref.start = start
  return ref
}

function parseVimeo(u: URL): VideoRef | null {
  const host = u.hostname.toLowerCase().replace(/^www\./, '')
  const seg = u.pathname.split('/').filter(Boolean)
  let id: string | undefined
  if (host === 'player.vimeo.com') {
    if (seg[0] !== 'video' || !seg[1]) return null
    id = seg[1]
  } else {
    if (!seg[0] || !/^\d+$/.test(seg[0])) return null
    id = seg[0]
  }
  let start: number | undefined
  const m = /[#?&]t=(\d+(?:\.\d+)?)s?/i.exec(`${u.search}${u.hash}`)
  if (m) start = Math.round(Number(m[1]))
  const ref: VideoRef = {
    provider: 'vimeo',
    videoId: id,
    watchUrl: `https://vimeo.com/${id}`,
    embedUrl: `https://player.vimeo.com/video/${id}?api=1#t=${start ?? 0}s`
  }
  if (start !== undefined) ref.start = start
  return ref
}

function parseDailymotion(u: URL): VideoRef | null {
  const host = u.hostname.toLowerCase().replace(/^www\./, '')
  const seg = u.pathname.split('/').filter(Boolean)
  let id: string | undefined
  if (host === 'dai.ly') {
    if (!seg[0]) return null
    id = seg[0]
  } else {
    if (seg[0] !== 'video' || !seg[1]) return null
    id = seg[1]
  }
  return {
    provider: 'dailymotion',
    videoId: id,
    watchUrl: `https://www.dailymotion.com/video/${id}`,
    embedUrl: `https://www.dailymotion.com/embed/video/${id}`
  }
}

function parseStreamable(u: URL): VideoRef | null {
  const seg = u.pathname.split('/').filter(Boolean)
  if (!seg[0]) return null
  return {
    provider: 'streamable',
    videoId: seg[0],
    watchUrl: `https://streamable.com/${seg[0]}`,
    embedUrl: `https://streamable.com/e/${seg[0]}`
  }
}

function parseTwitch(u: URL): VideoRef | null {
  const host = u.hostname.toLowerCase().replace(/^www\./, '')
  const seg = u.pathname.split('/').filter(Boolean)
  if (host === 'clips.twitch.tv') {
    if (!seg[0]) return null
    return { provider: 'twitch', videoId: seg[0], watchUrl: `https://clips.twitch.tv/${seg[0]}` }
  }
  if (seg[0] === 'videos' && seg[1]) {
    return { provider: 'twitch', videoId: seg[1], watchUrl: `https://www.twitch.tv/videos/${seg[1]}` }
  }
  if (seg.length >= 3 && seg[1] === 'clip' && seg[2]) {
    return { provider: 'twitch', videoId: seg[2], watchUrl: `https://clips.twitch.tv/${seg[2]}` }
  }
  if (seg.length === 1 && seg[0]) {
    return { provider: 'twitch', videoId: seg[0], watchUrl: `https://www.twitch.tv/${seg[0]}` }
  }
  return null
}

function parseDirect(u: URL): VideoRef | null {
  if (!DIRECT_EXT.test(u.pathname.toLowerCase())) return null
  return { provider: 'direct', watchUrl: u.toString(), embedUrl: u.toString() }
}

/**
 * Recognises YouTube, Vimeo, Dailymotion, Streamable, Twitch and direct video URLs.
 * Returns null for anything else.
 */
export function parseVideoUrl(url: string): VideoRef | null {
  if (typeof url !== 'string') return null
  const t = url.trim()
  if (!t) return null
  let u: URL
  try {
    u = new URL(t)
  } catch {
    return null
  }
  if (!isHttp(u)) return null
  const host = u.hostname.toLowerCase()
  if (YT_HOST.test(host) || host === 'youtu.be' || host === 'www.youtu.be') return parseYoutube(u)
  if (VIMEO_HOST.test(host)) return parseVimeo(u)
  if (DAILYMOTION_HOST.test(host) || host === 'dai.ly') return parseDailymotion(u)
  if (STREAMABLE_HOST.test(host)) return parseStreamable(u)
  if (TWITCH_HOST.test(host) || host === 'clips.twitch.tv') return parseTwitch(u)
  return parseDirect(u)
}
