/**
 * Pure auto-tagging logic for imported library items. Shared so the renderer can preview tags
 * before an import and the tests can exercise the rules without Electron.
 */

export interface AutotagInput {
  fileName: string
  folders: string[]
  w: number
  h: number
  /** 0 means "unknown" (e.g. SVG, where we did not rasterise to count colours). */
  colorCount: number
  hasAlpha: boolean
  dominantRgb: [number, number, number] | null
}

export interface AutotagResult {
  tags: string[]
  pixel: boolean
}

const PURE_NUMBER = /^\d+$/

/** Splits a camelCase / kebab / snake / spaced name into lower-case words. */
export function wordsFrom(name: string): string[] {
  const noExt = name.replace(/\.[a-z0-9]+$/i, '')
  return noExt
    .split(/[-_\s]+/)
    .flatMap((part) => part.replace(/([a-z0-9])([A-Z])/g, '$1 $2').split(/\s+/))
    .map((s) => s.toLowerCase().trim())
    .filter((s) => s.length > 0 && !PURE_NUMBER.test(s))
}

export function sizeClass(w: number, h: number): string {
  const m = Math.max(w, h)
  if (m <= 64) return 'small'
  if (m <= 512) return 'medium'
  return 'large'
}

/** A coarse hue name for a dominant colour. */
export function hueName([r, g, b]: [number, number, number]): string {
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const v = max / 255
  const s = max === 0 ? 0 : (max - min) / max
  if (v < 0.15) return 'black'
  if (v > 0.9 && s < 0.2) return 'white'
  if (s < 0.2) return 'grey'

  let h: number
  if (max === r) h = ((g - b) / (max - min || 1)) * 60
  else if (max === g) h = ((b - r) / (max - min || 1) + 2) * 60
  else h = ((r - g) / (max - min || 1) + 4) * 60
  if (h < 0) h += 360

  if (h >= 15 && h < 60 && v < 0.55 && s >= 0.35) return 'brown'
  if (h < 15 || h >= 345) return 'red'
  if (h < 45) return 'orange'
  if (h < 70) return 'yellow'
  if (h < 165) return 'green'
  if (h < 195) return 'teal'
  if (h < 260) return 'blue'
  if (h < 300) return 'purple'
  return 'pink'
}

export function autoTags(input: AutotagInput): AutotagResult {
  const tags = new Set<string>()
  for (const w of wordsFrom(input.fileName)) tags.add(w)
  for (const f of input.folders) {
    const t = f.trim().toLowerCase()
    if (t) tags.add(t)
  }
  const pixel = Math.max(input.w, input.h) <= 64 || (input.colorCount > 0 && input.colorCount <= 16)
  if (pixel) tags.add('pixel')
  if (input.hasAlpha) tags.add('transparent')
  if (input.dominantRgb) tags.add(hueName(input.dominantRgb))
  tags.add(sizeClass(input.w, input.h))
  return { tags: [...tags], pixel }
}
