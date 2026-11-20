/**
 * RoadWorks' own pixel glyph renderer. It turns any RGBA bitmap into a 16x16 glyph drawn at 2x (32x32 RGBA),
 * either in theme shades of an accent colour or in the source's own colours.
 */

export const GLYPH_GRID = 16
export const GLYPH_SCALE = 2
export const GLYPH_SIZE = GLYPH_GRID * GLYPH_SCALE // 32

export type GlyphStyle = 'theme' | 'color'

function snap(c: number): number {
  return Math.round(c / 51) * 51
}

function band(c: number, b: number): number {
  const v =
    b === 0 ? c * 0.4 : b === 1 ? c * 0.62 : b === 2 ? c * 0.85 : c + (255 - c) * 0.45
  return Math.max(0, Math.min(255, Math.round(v)))
}

/**
 * Turns an RGBA (not BGRA) bitmap of any size into a 16x16 glyph drawn at 2x (32x32 RGBA).
 * `style: 'theme'` recolours the opaque cells into shades of `accent`; `'color'` snaps the
 * source colours to a 6-step ramp.
 */
export function pixelate(
  rgba: Uint8ClampedArray,
  w: number,
  h: number,
  style: GlyphStyle,
  accent: [number, number, number]
): Uint8ClampedArray {
  if (rgba.length !== w * h * 4) throw new Error('rgba length does not match width*height*4')

  const cells = GLYPH_GRID * GLYPH_GRID
  const cellR = new Int32Array(cells)
  const cellG = new Int32Array(cells)
  const cellB = new Int32Array(cells)
  const cellA = new Int32Array(cells)

  for (let cy = 0; cy < GLYPH_GRID; cy++) {
    for (let cx = 0; cx < GLYPH_GRID; cx++) {
      let sumA = 0
      let sumR = 0
      let sumG = 0
      let sumB = 0
      let count = 0
      for (let sy = 0; sy < h; sy++) {
        for (let sx = 0; sx < w; sx++) {
          if (Math.floor(((sx + 0.5) * GLYPH_GRID) / w) !== cx) continue
          if (Math.floor(((sy + 0.5) * GLYPH_GRID) / h) !== cy) continue
          const i = (sy * w + sx) * 4
          const r = rgba[i]
          const g = rgba[i + 1]
          const b = rgba[i + 2]
          const a = rgba[i + 3]
          sumA += a
          sumR += r * a
          sumG += g * a
          sumB += b * a
          count++
        }
      }
      if (count === 0) {
        const sx = Math.min(w - 1, Math.floor(((cx + 0.5) * w) / GLYPH_GRID))
        const sy = Math.min(h - 1, Math.floor(((cy + 0.5) * h) / GLYPH_GRID))
        const i = (sy * w + sx) * 4
        const r = rgba[i]
        const g = rgba[i + 1]
        const b = rgba[i + 2]
        const a = rgba[i + 3]
        sumA = a
        sumR = r * a
        sumG = g * a
        sumB = b * a
        count = 1
      }
      const ci = cy * GLYPH_GRID + cx
      if (sumA / count < 128) continue
      cellA[ci] = 255
      cellR[ci] = Math.round(sumR / sumA)
      cellG[ci] = Math.round(sumG / sumA)
      cellB[ci] = Math.round(sumB / sumA)
    }
  }

  if (style === 'color') {
    for (let i = 0; i < cellA.length; i++) {
      if (cellA[i] === 0) continue
      cellR[i] = snap(cellR[i])
      cellG[i] = snap(cellG[i])
      cellB[i] = snap(cellB[i])
    }
  } else {
    const y = new Float64Array(cellA.length)
    let ymin = Infinity
    let ymax = -Infinity
    for (let i = 0; i < cellA.length; i++) {
      if (cellA[i] === 0) continue
      y[i] = (299 * cellR[i] + 587 * cellG[i] + 114 * cellB[i]) / 1000
      if (y[i] < ymin) ymin = y[i]
      if (y[i] > ymax) ymax = y[i]
    }
    const flat = ymax - ymin < 24
    for (let i = 0; i < cellA.length; i++) {
      if (cellA[i] === 0) continue
      let b = 2
      if (!flat) b = Math.min(3, Math.floor(((y[i] - ymin) / (ymax - ymin)) * 4))
      cellR[i] = band(accent[0], b)
      cellG[i] = band(accent[1], b)
      cellB[i] = band(accent[2], b)
    }
  }

  const out = new Uint8ClampedArray(GLYPH_SIZE * GLYPH_SIZE * 4)
  for (let y = 0; y < GLYPH_SIZE; y++) {
    for (let x = 0; x < GLYPH_SIZE; x++) {
      const ci = Math.floor(y / GLYPH_SCALE) * GLYPH_GRID + Math.floor(x / GLYPH_SCALE)
      const o = (y * GLYPH_SIZE + x) * 4
      out[o] = cellR[ci]
      out[o + 1] = cellG[ci]
      out[o + 2] = cellB[ci]
      out[o + 3] = cellA[ci]
    }
  }
  return out
}
