import { describe, it, expect } from 'vitest'
import {
  parseVideoUrl,
  parseTimestamp,
  formatTimestamp,
  withTimestamp,
  embedUrlFor,
  type VideoRef
} from '../../../src/shared/video'

const YT_ID = 'jNQXAC9IVRw'

describe('parseVideoUrl / YouTube', () => {
  it('watch with t= param', () => {
    const r = parseVideoUrl(`https://www.youtube.com/watch?v=${YT_ID}&t=5s`)!
    expect(r.provider).toBe('youtube')
    expect(r.videoId).toBe(YT_ID)
    expect(r.start).toBe(5)
    expect(r.watchUrl).toBe(`https://www.youtube.com/watch?v=${YT_ID}`)
  })
  it('watch with extra params', () => {
    const r = parseVideoUrl(`https://www.youtube.com/watch?v=${YT_ID}&feature=share&t=90`)!
    expect(r.videoId).toBe(YT_ID)
    expect(r.start).toBe(90)
  })
  it('m.youtube.com host', () => {
    expect(parseVideoUrl(`https://m.youtube.com/watch?v=${YT_ID}`)?.videoId).toBe(YT_ID)
  })
  it('music.youtube.com host', () => {
    expect(parseVideoUrl(`https://music.youtube.com/watch?v=${YT_ID}`)?.provider).toBe('youtube')
  })
  it('youtu.be short link', () => {
    const r = parseVideoUrl(`https://youtu.be/${YT_ID}`)!
    expect(r.provider).toBe('youtube')
    expect(r.videoId).toBe(YT_ID)
  })
  it('youtu.be with t=1m30s', () => {
    expect(parseVideoUrl(`https://youtu.be/${YT_ID}?t=1m30s`)?.start).toBe(90)
  })
  it('shorts', () => {
    expect(parseVideoUrl(`https://www.youtube.com/shorts/${YT_ID}`)?.videoId).toBe(YT_ID)
  })
  it('live', () => {
    expect(parseVideoUrl(`https://www.youtube.com/live/${YT_ID}`)?.videoId).toBe(YT_ID)
  })
  it('embed form maps to nocookie embed', () => {
    const r = parseVideoUrl(`https://www.youtube.com/embed/${YT_ID}`)!
    expect(r.embedUrl).toContain('youtube-nocookie.com/embed/')
    expect(r.embedUrl).toContain('enablejsapi=1')
  })
  it('youtube-nocookie embed', () => {
    expect(parseVideoUrl(`https://www.youtube-nocookie.com/embed/${YT_ID}`)?.videoId).toBe(YT_ID)
  })
  it('playlist', () => {
    const r = parseVideoUrl('https://www.youtube.com/playlist?list=PLabc123')!
    expect(r.listId).toBe('PLabc123')
    expect(r.videoId).toBeUndefined()
    expect(r.embedUrl).toContain('videoseries?list=PLabc123')
  })
  it('watch with list', () => {
    const r = parseVideoUrl(`https://www.youtube.com/watch?v=${YT_ID}&list=PLabc123`)!
    expect(r.videoId).toBe(YT_ID)
    expect(r.listId).toBe('PLabc123')
    expect(r.watchUrl).toContain('list=PLabc123')
  })
  it('start= param', () => {
    expect(parseVideoUrl(`https://www.youtube.com/watch?v=${YT_ID}&start=75`)?.start).toBe(75)
  })
  it('#t= hash', () => {
    expect(parseVideoUrl(`https://www.youtube.com/watch?v=${YT_ID}#t=2m`)?.start).toBe(120)
  })
  it('thumbUrl is the hqdefault image', () => {
    expect(parseVideoUrl(`https://youtu.be/${YT_ID}`)?.thumbUrl).toBe(`https://i.ytimg.com/vi/${YT_ID}/hqdefault.jpg`)
  })
})

describe('parseVideoUrl / other providers', () => {
  it('vimeo', () => {
    const r = parseVideoUrl('https://vimeo.com/123456789')!
    expect(r.provider).toBe('vimeo')
    expect(r.videoId).toBe('123456789')
    expect(r.embedUrl).toContain('player.vimeo.com/video/123456789')
  })
  it('player.vimeo.com', () => {
    expect(parseVideoUrl('https://player.vimeo.com/video/123456789')?.videoId).toBe('123456789')
  })
  it('dailymotion', () => {
    const r = parseVideoUrl('https://www.dailymotion.com/video/x7xyz')!
    expect(r.provider).toBe('dailymotion')
    expect(r.embedUrl).toBe('https://www.dailymotion.com/embed/video/x7xyz')
  })
  it('dai.ly short link', () => {
    expect(parseVideoUrl('https://dai.ly/x7xyz')?.videoId).toBe('x7xyz')
  })
  it('streamable', () => {
    const r = parseVideoUrl('https://streamable.com/abc123')!
    expect(r.provider).toBe('streamable')
    expect(r.embedUrl).toBe('https://streamable.com/e/abc123')
  })
  it('twitch video has no embed', () => {
    const r = parseVideoUrl('https://www.twitch.tv/videos/1234567890')!
    expect(r.provider).toBe('twitch')
    expect(r.embedUrl).toBeUndefined()
  })
  it('twitch clip', () => {
    const r = parseVideoUrl('https://clips.twitch.tv/AbcDef')!
    expect(r.provider).toBe('twitch')
    expect(r.videoId).toBe('AbcDef')
  })
  it('twitch channel', () => {
    const r = parseVideoUrl('https://www.twitch.tv/somechannel')!
    expect(r.provider).toBe('twitch')
    expect(r.embedUrl).toBeUndefined()
  })
})

describe('parseVideoUrl / direct', () => {
  it('mp4', () => {
    const r = parseVideoUrl('https://example.com/video.mp4')!
    expect(r.provider).toBe('direct')
    expect(r.embedUrl).toBe('https://example.com/video.mp4')
  })
  it('webm with query', () => {
    expect(parseVideoUrl('https://example.com/x.webm?foo=bar')?.provider).toBe('direct')
  })
  it('mov and m4v', () => {
    expect(parseVideoUrl('https://example.com/movie.mov')?.provider).toBe('direct')
    expect(parseVideoUrl('https://example.com/movie.M4V')?.provider).toBe('direct')
  })
})

describe('parseVideoUrl / must not match', () => {
  it('plain page', () => {
    expect(parseVideoUrl('https://example.com/')).toBeNull()
  })
  it('youtube.com home', () => {
    expect(parseVideoUrl('https://www.youtube.com/')).toBeNull()
  })
  it('watch with no id', () => {
    expect(parseVideoUrl('https://www.youtube.com/watch')).toBeNull()
  })
  it('youtube channel handle', () => {
    expect(parseVideoUrl('https://www.youtube.com/@somehandle')).toBeNull()
  })
  it('image url', () => {
    expect(parseVideoUrl('https://example.com/image.jpg')).toBeNull()
  })
  it('non-http protocol', () => {
    expect(parseVideoUrl('ftp://example.com/video.mp4')).toBeNull()
  })
  it('garbage', () => {
    expect(parseVideoUrl('not a url')).toBeNull()
    expect(parseVideoUrl('')).toBeNull()
  })
})

describe('parseTimestamp', () => {
  it.each([
    ['90', 90],
    ['1:30', 90],
    ['1:02:03', 3723],
    ['1h2m3s', 3723],
    ['2m', 120],
    ['45s', 45],
    ['0', 0],
    [' 1:30 ', 90]
  ])('parses %s', (s, n) => {
    expect(parseTimestamp(s)).toBe(n)
  })
  it.each([['abc'], [''], ['1:2:3:4'], ['1x']])('rejects %s', (s) => {
    expect(parseTimestamp(s)).toBeNull()
  })
})

describe('formatTimestamp', () => {
  it('formats minutes and seconds', () => {
    expect(formatTimestamp(75)).toBe('1:15')
    expect(formatTimestamp(59)).toBe('0:59')
    expect(formatTimestamp(0)).toBe('0:00')
  })
  it('formats hours', () => {
    expect(formatTimestamp(3723)).toBe('1:02:03')
  })
  it('clamps negatives and rounds', () => {
    expect(formatTimestamp(-5)).toBe('0:00')
    expect(formatTimestamp(74.6)).toBe('1:15')
  })
})

describe('withTimestamp', () => {
  const yt: VideoRef = { provider: 'youtube', videoId: 'abc', watchUrl: 'https://www.youtube.com/watch?v=abc' }
  it('youtube watch url with t', () => {
    expect(withTimestamp(yt, 90)).toBe('https://www.youtube.com/watch?v=abc&t=90s')
  })
  it('vimeo fragment', () => {
    const v: VideoRef = { provider: 'vimeo', videoId: '123', watchUrl: 'https://vimeo.com/123' }
    expect(withTimestamp(v, 90)).toBe('https://vimeo.com/123#t=90s')
  })
  it('direct returns the file url', () => {
    const d: VideoRef = { provider: 'direct', watchUrl: 'https://example.com/v.mp4' }
    expect(withTimestamp(d, 90)).toBe('https://example.com/v.mp4')
  })
})

describe('embedUrlFor', () => {
  it('overrides youtube start', () => {
    const r = parseVideoUrl(`https://youtu.be/${YT_ID}`)!
    expect(embedUrlFor(r, 75)).toContain('start=75')
    expect(embedUrlFor(r)).toContain('start=0')
  })
  it('keeps direct url', () => {
    const r = parseVideoUrl('https://example.com/v.mp4')!
    expect(embedUrlFor(r, 10)).toBe('https://example.com/v.mp4')
  })
})
