import { describe, it, expect } from 'vitest'
import { pixelate, GLYPH_GRID, GLYPH_SCALE, GLYPH_SIZE } from '../../../src/shared/library/glyph'

/** Builds an RGBA (not BGRA) bitmap from a pixel function. */
function rgba(w: number, h: number, pixel: (x: number, y: number) => [number, number, number, number]): Uint8ClampedArray {
  const data = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const [r, g, b, a] = pixel(x, y)
      const i = (y * w + x) * 4
      data[i] = r
      data[i + 1] = g
      data[i + 2] = b
      data[i + 3] = a
    }
  }
  return data
}

function at(out: Uint8ClampedArray, x: number, y: number): [number, number, number, number] {
  const i = (y * GLYPH_SIZE + x) * 4
  return [out[i], out[i + 1], out[i + 2], out[i + 3]]
}

function band(accent: [number, number, number], b: number): [number, number, number] {
  const channel = (c: number): number => {
    const v = b === 0 ? c * 0.4 : b === 1 ? c * 0.62 : b === 2 ? c * 0.85 : c + (255 - c) * 0.45
    return Math.max(0, Math.min(255, Math.round(v)))
  }
  return [channel(accent[0]), channel(accent[1]), channel(accent[2])]
}

describe('glyph pixelate', () => {
  it('solid red stays red', () => {
    const input = rgba(32, 32, () => [255, 0, 0, 255])
    const output = pixelate(input, 32, 32, 'color', [0, 0, 0])
    expect(output).toHaveLength(32 * 32 * 4)
    for (let i = 0; i < output.length; i += 4) {
      expect([output[i], output[i + 1], output[i + 2], output[i + 3]]).toEqual([255, 0, 0, 255])
    }
  })

  it('transparent input stays empty', () => {
    const input = rgba(32, 32, () => [0, 0, 0, 0])
    const output = pixelate(input, 32, 32, 'color', [0, 0, 0])
    for (const b of output) expect(b).toBe(0)
  })

  it('theme bands run from dark to light', () => {
    const input = rgba(GLYPH_GRID, GLYPH_GRID, (_x, y) => {
      const v = y * 17
      return [v, v, v, 255]
    })
    const accent: [number, number, number] = [222, 44, 36]
    const output = pixelate(input, GLYPH_GRID, GLYPH_GRID, 'theme', accent)

    expect(band(accent, 0)).toEqual([89, 18, 14])
    expect(band(accent, 3)).toEqual([237, 139, 135])
    expect(at(output, 0, 0)).toEqual([89, 18, 14, 255])
    expect(at(output, 0, 1)).toEqual([89, 18, 14, 255])
    expect(at(output, 0, 30)).toEqual([237, 139, 135, 255])
    expect(at(output, 0, 31)).toEqual([237, 139, 135, 255])
  })

  it('one opaque cell becomes a 2x2 block', () => {
    const input = rgba(GLYPH_GRID, GLYPH_GRID, (x, y) => (x === 5 && y === 7 ? [255, 0, 0, 255] : [0, 0, 0, 0]))
    const output = pixelate(input, GLYPH_GRID, GLYPH_GRID, 'color', [0, 0, 0])
    for (let y = 0; y < GLYPH_SIZE; y++) {
      for (let x = 0; x < GLYPH_SIZE; x++) {
        const opaque = (x === 10 || x === 11) && (y === 14 || y === 15)
        expect(at(output, x, y)[3]).toBe(opaque ? 255 : 0)
      }
    }
  })

  it('left half opaque, right half transparent', () => {
    const input = rgba(48, 48, (x) => (x < 24 ? [0, 255, 0, 255] : [0, 0, 0, 0]))
    const output = pixelate(input, 48, 48, 'color', [0, 0, 0])
    for (let y = 0; y < GLYPH_SIZE; y++) {
      for (let x = 0; x < GLYPH_SIZE; x++) {
        expect(at(output, x, y)[3]).toBe(x < 16 ? 255 : 0)
      }
    }
  })

  it('colour style snaps to the ramp', () => {
    const input = rgba(1, 1, () => [30, 100, 200, 255])
    const output = pixelate(input, 1, 1, 'color', [0, 0, 0])
    expect(at(output, 0, 0)).toEqual([51, 102, 204, 255])
  })

  it('rejects a bad length', () => {
    expect(() => pixelate(new Uint8ClampedArray(3), 1, 1, 'color', [0, 0, 0])).toThrow()
  })

  it('scale is 2', () => {
    expect(GLYPH_SCALE).toBe(2)
    expect(GLYPH_SIZE).toBe(32)
  })
})
