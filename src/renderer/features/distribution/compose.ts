import { GIFEncoder, applyPalette, quantize } from 'gifenc'
import { SHOWCASE_SIZES, type Kit, type KitMedia } from '@shared/distribution'

/**
 * Pictures made from what people gathered: showcase images laid out on a canvas, and GIFs from pictures
 * or a clip. Nothing is invented; every pixel comes from the kit's own media, text and logo.
 */

export const mediaUrl = (m: KitMedia): string => window.pb.asset.url(m.asset.id, m.asset.ext)

export async function mediaBytes(m: KitMedia): Promise<Uint8Array> {
  const res = await fetch(mediaUrl(m))
  if (!res.ok) throw new Error(`“${m.name}” is missing from this workspace's files.`)
  return new Uint8Array(await res.arrayBuffer())
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('A picture could not be loaded.'))
    img.src = src
  })
}

/** Fills a box with a picture, cropped around its focus point (0..1 each way). */
function cover(g: CanvasRenderingContext2D, img: CanvasImageSource & { width: number; height: number }, x: number, y: number, w: number, h: number, focus = { x: 0.5, y: 0.5 }): void {
  const iw = (img as HTMLImageElement).naturalWidth || img.width
  const ih = (img as HTMLImageElement).naturalHeight || img.height
  const k = Math.max(w / iw, h / ih)
  const sw = w / k
  const sh = h / k
  const sx = Math.min(iw - sw, Math.max(0, focus.x * iw - sw / 2))
  const sy = Math.min(ih - sh, Math.max(0, focus.y * ih - sh / 2))
  g.drawImage(img, sx, sy, sw, sh, x, y, w, h)
}

/** Writes text into a width, breaking at spaces; answers the y below the last line. */
function wrap(g: CanvasRenderingContext2D, text: string, x: number, y: number, maxW: number, lineH: number, maxLines = 6): number {
  const words = text.split(/\s+/).filter(Boolean)
  let line = ''
  let lines = 0
  for (const w of words) {
    const t = line ? `${line} ${w}` : w
    if (g.measureText(t).width > maxW && line) {
      g.fillText(line, x, y)
      y += lineH
      line = w
      if (++lines >= maxLines - 1) break
    } else line = t
  }
  if (line) {
    g.fillText(line, x, y)
    y += lineH
  }
  return y
}

const FONT = '"Barlow Semi Condensed", "Barlow", system-ui, sans-serif'

/** Draws the kit's showcase image (layout, pictures, title, logo) and answers the canvas. */
export async function drawShowcase(kit: Kit, logo: string | null): Promise<HTMLCanvasElement> {
  const { w: W, h: H } = SHOWCASE_SIZES[kit.showcase.size]
  const c = document.createElement('canvas')
  c.width = W
  c.height = H
  const g = c.getContext('2d')!
  await document.fonts?.ready
  const accent = kit.setup.accent
  const dark = kit.showcase.dark
  const bg = dark ? '#0f1317' : '#f3f4f6'
  const fg = dark ? '#f5f6f7' : '#14181c'
  const dim = dark ? 'rgba(245,246,247,0.72)' : 'rgba(20,24,28,0.7)'
  g.fillStyle = bg
  g.fillRect(0, 0, W, H)
  const media = kit.showcase.images.map((id) => kit.media.find((m) => m.id === id)).filter((m): m is KitMedia => !!m && m.kind === 'image')
  const imgs = await Promise.all(media.map((m) => loadImage(mediaUrl(m)).then((img) => ({ m, img })).catch(() => null)))
  const pics = imgs.filter((x): x is { m: KitMedia; img: HTMLImageElement } => !!x)
  const focus = (m: KitMedia): { x: number; y: number } => kit.showcase.focus[m.id] ?? { x: 0.5, y: 0.5 }
  const u = Math.min(W, H) / 1080 // one "unit" at this size
  const pad = Math.round(56 * u)
  const gap = Math.round(14 * u)
  const title = (x: number, y: number, maxW: number, size = 96): number => {
    g.fillStyle = fg
    g.font = `700 ${Math.round(size * u)}px ${FONT}`
    g.textBaseline = 'top'
    let yy = wrap(g, kit.showcase.title, x, y, maxW, Math.round(size * 1.05 * u), 2)
    if (kit.showcase.subtitle) {
      g.fillStyle = dim
      g.font = `500 ${Math.round(size * 0.42 * u)}px ${FONT}`
      yy = wrap(g, kit.showcase.subtitle, x, yy + Math.round(8 * u), maxW, Math.round(size * 0.52 * u), 2)
    }
    return yy
  }
  const placeholder = (x: number, y: number, w: number, h: number): void => {
    g.fillStyle = dark ? '#1b2128' : '#dde1e6'
    g.fillRect(x, y, w, h)
  }
  const layout = kit.showcase.layout
  if (layout === 'hero') {
    if (pics[0]) cover(g, pics[0].img, 0, 0, W, H, focus(pics[0].m))
    else placeholder(0, 0, W, H)
    const grad = g.createLinearGradient(0, H * 0.45, 0, H)
    grad.addColorStop(0, 'rgba(0,0,0,0)')
    grad.addColorStop(1, dark ? 'rgba(8,10,12,0.92)' : 'rgba(243,244,246,0.94)')
    g.fillStyle = grad
    g.fillRect(0, 0, W, H)
    g.fillStyle = accent
    g.fillRect(pad, H - pad - Math.round(230 * u), Math.round(10 * u), Math.round(200 * u))
    title(pad + Math.round(30 * u), H - pad - Math.round(230 * u), W - pad * 2 - Math.round(30 * u))
  } else if (layout === 'feature') {
    const iw = Math.round(W * 0.58)
    if (pics[0]) cover(g, pics[0].img, 0, 0, iw, H, focus(pics[0].m))
    else placeholder(0, 0, iw, H)
    g.fillStyle = accent
    g.fillRect(iw, 0, Math.round(8 * u), H)
    const x = iw + pad
    let y = title(x, pad + Math.round(70 * u), W - x - pad, 72)
    g.font = `500 ${Math.round(34 * u)}px ${FONT}`
    for (const f of kit.info.features.slice(0, 6)) {
      g.fillStyle = accent
      g.fillRect(x, y + Math.round(26 * u), Math.round(12 * u), Math.round(12 * u))
      g.fillStyle = fg
      y = wrap(g, f, x + Math.round(28 * u), y + Math.round(14 * u), W - x - pad - Math.round(28 * u), Math.round(40 * u), 2)
    }
  } else {
    // grid and pair: a title band, then the pictures.
    const band = Math.round(H * 0.24)
    g.fillStyle = accent
    g.fillRect(0, band - Math.round(6 * u), W, Math.round(6 * u))
    title(pad, Math.round(pad * 0.8), W - pad * 2 - (kit.showcase.logo && logo ? Math.round(200 * u) : 0), 84)
    const top = band + gap
    const area = { x: gap, y: top, w: W - gap * 2, h: H - top - gap }
    const list = layout === 'pair' ? pics.slice(0, 2) : pics.slice(0, 4)
    const n = Math.max(1, list.length)
    const cells =
      layout === 'pair' || n === 2
        ? [0, 1].map((i) => ({ x: area.x + i * ((area.w + gap) / 2), y: area.y, w: (area.w - gap) / 2, h: area.h }))
        : n === 1
          ? [area]
          : n === 3
            ? [
                { x: area.x, y: area.y, w: (area.w - gap) * 0.6, h: area.h },
                { x: area.x + (area.w - gap) * 0.6 + gap, y: area.y, w: (area.w - gap) * 0.4, h: (area.h - gap) / 2 },
                { x: area.x + (area.w - gap) * 0.6 + gap, y: area.y + (area.h + gap) / 2, w: (area.w - gap) * 0.4, h: (area.h - gap) / 2 }
              ]
            : [0, 1, 2, 3].map((i) => ({ x: area.x + (i % 2) * ((area.w + gap) / 2), y: area.y + Math.floor(i / 2) * ((area.h + gap) / 2), w: (area.w - gap) / 2, h: (area.h - gap) / 2 }))
    cells.forEach((cell, i) => {
      const p = list[i]
      if (p) cover(g, p.img, cell.x, cell.y, cell.w, cell.h, focus(p.m))
      else placeholder(cell.x, cell.y, cell.w, cell.h)
      const cap = p?.m.caption
      if (cap) {
        g.font = `600 ${Math.round(30 * u)}px ${FONT}`
        const tw = g.measureText(cap).width + Math.round(28 * u)
        g.fillStyle = 'rgba(8,10,12,0.72)'
        g.fillRect(cell.x + Math.round(16 * u), cell.y + cell.h - Math.round(64 * u), tw, Math.round(46 * u))
        g.fillStyle = '#f5f6f7'
        g.textBaseline = 'middle'
        g.fillText(cap, cell.x + Math.round(30 * u), cell.y + cell.h - Math.round(41 * u))
        g.textBaseline = 'top'
      }
    })
  }
  if (kit.showcase.logo && logo) {
    const img = await loadImage(logo).catch(() => null)
    if (img) {
      const s = Math.round(150 * u)
      const k = Math.min(s / img.naturalWidth, s / img.naturalHeight)
      g.drawImage(img, W - pad - img.naturalWidth * k, pad * 0.7, img.naturalWidth * k, img.naturalHeight * k)
    }
  }
  return c
}

export function canvasPng(c: HTMLCanvasElement): Promise<Uint8Array> {
  return new Promise((resolve, reject) => c.toBlob((b) => (b ? b.arrayBuffer().then((a) => resolve(new Uint8Array(a)), reject) : reject(new Error('Could not make the picture.'))), 'image/png'))
}

/** One GIF frame: the canvas's pixels reduced to 256 colours. */
function addFrame(gif: ReturnType<typeof GIFEncoder>, c: HTMLCanvasElement, delay: number): void {
  const g = c.getContext('2d', { willReadFrequently: true })!
  const { data } = g.getImageData(0, 0, c.width, c.height)
  const palette = quantize(data, 256)
  gif.writeFrame(applyPalette(data, palette), c.width, c.height, { palette, delay })
}

/**
 * A looping GIF: a slideshow of the kit's chosen pictures, or a stretch of a clip sampled at the chosen
 * frame rate. Reports progress (0..1) as it goes. Long clips are capped at 300 frames.
 */
export async function makeGif(kit: Kit, progress?: (p: number) => void): Promise<Uint8Array> {
  const { gif: s } = kit
  const gif = GIFEncoder()
  const c = document.createElement('canvas')
  const clip = s.clip ? kit.media.find((m) => m.id === s.clip && m.kind === 'video') : undefined
  if (clip) {
    const v = document.createElement('video')
    v.crossOrigin = 'anonymous'
    v.muted = true
    v.preload = 'auto'
    v.src = mediaUrl(clip)
    await new Promise<void>((res, rej) => {
      v.onloadeddata = () => res()
      v.onerror = () => rej(new Error('The clip could not be read.'))
    })
    const end = Math.min(s.end > s.start ? s.end : s.start + 4, v.duration || s.start + 4)
    const step = 1 / s.fps
    const count = Math.min(300, Math.max(1, Math.floor((end - s.start) / step)))
    c.width = Math.round(s.width)
    c.height = Math.round((s.width * v.videoHeight) / Math.max(1, v.videoWidth)) || Math.round(s.width * 0.5625)
    const g = c.getContext('2d', { willReadFrequently: true })!
    for (let i = 0; i < count; i++) {
      v.currentTime = s.start + i * step
      await new Promise<void>((res) => (v.onseeked = () => res()))
      g.drawImage(v, 0, 0, c.width, c.height)
      addFrame(gif, c, Math.round(1000 / s.fps))
      progress?.((i + 1) / count)
    }
  } else {
    const frames = s.frames.map((id) => kit.media.find((m) => m.id === id)).filter((m): m is KitMedia => !!m && m.kind === 'image')
    if (!frames.length) throw new Error('Pick some pictures (or a clip) for the GIF first.')
    const imgs = await Promise.all(frames.map((m) => loadImage(mediaUrl(m))))
    c.width = Math.round(s.width)
    c.height = Math.round((s.width * imgs[0].naturalHeight) / Math.max(1, imgs[0].naturalWidth))
    const g = c.getContext('2d', { willReadFrequently: true })!
    imgs.forEach((img, i) => {
      g.fillStyle = '#000'
      g.fillRect(0, 0, c.width, c.height)
      cover(g, img, 0, 0, c.width, c.height, kit.showcase.focus[frames[i].id])
      addFrame(gif, c, Math.round(s.frameMs))
      progress?.((i + 1) / imgs.length)
    })
  }
  gif.finish()
  return gif.bytes()
}
