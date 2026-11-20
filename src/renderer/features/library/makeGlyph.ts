import type { LibraryItem } from '@shared/api'
import { GLYPH_SIZE, pixelate, type GlyphStyle } from '@shared/library/glyph'
import manifest from '../../../../resources/glyphs/manifest.json'
import { loadIcon } from './iconResolver'

export const GLYPH_COLLECTION = 'RoadWorks Glyphs'
const SRC = 64

/** The theme accent as RGB (glyphs in "theme" style are shades of it). */
export function accentRgb(): [number, number, number] {
  const v = getComputedStyle(document.documentElement).getPropertyValue('--pb-accent').trim()
  const m = /^#?([0-9a-f]{6})$/i.exec(v)
  if (m) {
    const n = parseInt(m[1], 16)
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
  }
  return [242, 193, 78]
}

/**
 * Draws any image URL into a 64 x 64 RGBA bitmap, centred and fitted. `thicken` draws it again at
 * offsets up to that many pixels: line icons are thin, and the pixelator averages 4 x 4 cells, so
 * unthickened strokes would fall under its opacity threshold and vanish.
 */
export async function rasterize(url: string, size = SRC, thicken = 1): Promise<Uint8ClampedArray> {
  const img = new Image()
  img.crossOrigin = 'anonymous'
  img.src = url
  await img.decode()
  const c = new OffscreenCanvas(size, size)
  const ctx = c.getContext('2d')!
  const w = img.naturalWidth || size
  const h = img.naturalHeight || size
  const k = Math.min(size / w, size / h) * 0.94
  ctx.imageSmoothingEnabled = true
  const x = (size - w * k) / 2
  const y = (size - h * k) / 2
  for (let dx = -thicken; dx <= thicken; dx++) for (let dy = -thicken; dy <= thicken; dy++) ctx.drawImage(img, x + dx, y + dy, w * k, h * k)
  return ctx.getImageData(0, 0, size, size).data
}

function opaqueCells(rgba: Uint8ClampedArray): number {
  let n = 0
  for (let i = 3; i < rgba.length; i += 4) if (rgba[i] > 0) n++
  return n / (2 * 2) // 2x2 pixels per glyph cell
}

/** Turns an image into RoadWorks' 16 x 16 pixel glyph (drawn at 2x), as PNG bytes. */
export async function glyphPng(url: string, style: GlyphStyle = 'theme', accent = accentRgb()): Promise<Uint8Array> {
  let out = pixelate(await rasterize(url, SRC, 1), SRC, SRC, style, accent)
  // Very thin artwork: thicken more rather than produce an empty glyph.
  if (opaqueCells(out) < 12) out = pixelate(await rasterize(url, SRC, 2), SRC, SRC, style, accent)
  const c = new OffscreenCanvas(GLYPH_SIZE, GLYPH_SIZE)
  c.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(out), GLYPH_SIZE, GLYPH_SIZE), 0, 0)
  const blob = await c.convertToBlob({ type: 'image/png' })
  return new Uint8Array(await blob.arrayBuffer())
}

export async function makeGlyph(url: string, name: string, style: GlyphStyle = 'theme'): Promise<LibraryItem> {
  const bytes = await glyphPng(url, style)
  return window.pb.library.importBytes(`${name} glyph.png`, bytes, 'mine', GLYPH_COLLECTION)
}

export interface GlyphManifestEntry {
  name: string
  set: string
  icon: string
}

export const STARTER_GLYPHS: GlyphManifestEntry[] = (manifest as { glyphs: GlyphManifestEntry[] }).glyphs

let starting: Promise<number> | null = null

/** Makes the 48 starter glyphs the first time the library opens. Returns how many were made. */
export function ensureStarterGlyphs(onProgress?: (done: number, total: number) => void): Promise<number> {
  if (starting) return starting
  starting = (async () => {
    const existing = await window.pb.library.list('mine')
    if (existing.some((i) => i.collection === GLYPH_COLLECTION)) return 0
    let made = 0
    for (const g of STARTER_GLYPHS) {
      try {
        const url = await loadIcon(g.set, g.icon, '#ffffff')
        if (url) {
          await makeGlyph(url, g.name)
          made++
        }
      } catch (e) {
        console.warn('glyph failed', g, e)
      }
      onProgress?.(made, STARTER_GLYPHS.length)
    }
    return made
  })().finally(() => {
    starting = null
  })
  return starting
}
