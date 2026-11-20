import { describe, it, expect } from 'vitest'
import { linkAnnotations, nodeLinkUrl } from '../../../src/renderer/features/export/pdfLinks'

describe('PDF link annotations', () => {
  const region = { x: 100, y: 200, w: 1000, h: 500 }
  const image = { x: 28, y: 28, w: 500, h: 250 } // half scale, placed at the page margin

  it('maps a board rect to PDF points with y flipped', () => {
    const [a] = linkAnnotations(region, image, [{ rect: { x: 100, y: 200, w: 200, h: 100 }, url: 'https://a.example' }])
    // top-left of the region -> image top-left (x 28, y 28 + 250)
    expect(a.rect).toEqual([28, 228, 128, 278])
  })

  it('clips to the region and drops rects outside it', () => {
    const out = linkAnnotations(region, image, [
      { rect: { x: 1000, y: 600, w: 400, h: 400 }, url: 'https://clip.example' },
      { rect: { x: 0, y: 0, w: 50, h: 50 }, url: 'https://out.example' }
    ])
    expect(out).toHaveLength(1)
    expect(out[0].rect).toEqual([478, 28, 528, 78])
  })

  it('ignores non-web URLs', () => {
    expect(linkAnnotations(region, image, [{ rect: { x: 100, y: 200, w: 10, h: 10 }, url: 'javascript:alert(1)' }])).toEqual([])
  })

  it('knows which nodes link out', () => {
    expect(nodeLinkUrl('videolink', { url: 'https://youtu.be/x' })).toBe('https://youtu.be/x')
    expect(nodeLinkUrl('link', { url: '' })).toBeUndefined()
    expect(nodeLinkUrl('note', { url: 'https://x' })).toBeUndefined()
  })
})
