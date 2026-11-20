export interface Rect {
  x: number
  y: number
  w: number
  h: number
}

/**
 * Maps board-space rectangles inside a captured region onto where that region's image sits on a
 * PDF page. PDF coordinates grow upwards, so y is flipped. Rectangles are clipped to the region;
 * ones fully outside are dropped. Returns [x1, y1, x2, y2] in PDF points.
 */
export function linkAnnotations(region: Rect, image: Rect, links: { rect: Rect; url: string }[]): { rect: [number, number, number, number]; url: string }[] {
  if (region.w <= 0 || region.h <= 0) return []
  const kx = image.w / region.w
  const ky = image.h / region.h
  const out: { rect: [number, number, number, number]; url: string }[] = []
  for (const l of links) {
    const x1 = Math.max(l.rect.x, region.x)
    const y1 = Math.max(l.rect.y, region.y)
    const x2 = Math.min(l.rect.x + l.rect.w, region.x + region.w)
    const y2 = Math.min(l.rect.y + l.rect.h, region.y + region.h)
    if (x2 <= x1 || y2 <= y1 || !/^https?:\/\//i.test(l.url)) continue
    const px1 = image.x + (x1 - region.x) * kx
    const px2 = image.x + (x2 - region.x) * kx
    const top = image.y + image.h - (y1 - region.y) * ky
    const bottom = image.y + image.h - (y2 - region.y) * ky
    out.push({ rect: [round(px1), round(bottom), round(px2), round(top)], url: l.url })
  }
  return out
}

const round = (n: number): number => Math.round(n * 100) / 100

/** The URL a node links to in an exported PDF, if any. */
export function nodeLinkUrl(type: string, data: unknown): string | undefined {
  if (type !== 'link' && type !== 'videolink' && type !== 'browser') return undefined
  const url = (data as { url?: unknown } | null)?.url
  return typeof url === 'string' && url ? url : undefined
}
