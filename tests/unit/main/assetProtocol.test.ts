import { describe, it, expect } from 'vitest'
import { Assets } from '../../../src/main/workspace/assets'
import { serveAsset } from '../../../src/main/workspace/assetProtocol'
import { tmpRoot } from './tmp'

async function setup() {
  const a = new Assets(tmpRoot())
  const bytes = new Uint8Array(100).map((_, i) => i)
  const info = await a.importBytes(bytes, 'clip.mp4')
  return { a, info, bytes }
}

describe('serveAsset', () => {
  it('serves the whole file with 200 and content type', async () => {
    const { a, info } = await setup()
    const r = await serveAsset(a, `pb-asset://${info.id}.mp4`, null)
    expect(r.status).toBe(200)
    expect(r.headers.get('content-type')).toBe('video/mp4')
    expect(r.headers.get('accept-ranges')).toBe('bytes')
    expect(r.headers.get('access-control-allow-origin')).toBe('*')
    expect(new Uint8Array(await r.arrayBuffer())).toHaveLength(100)
  })
  it('serves a range with 206', async () => {
    const { a, info } = await setup()
    const r = await serveAsset(a, `pb-asset://${info.id}.mp4`, 'bytes=0-9')
    expect(r.status).toBe(206)
    expect(r.headers.get('content-range')).toBe('bytes 0-9/100')
    expect(r.headers.get('content-length')).toBe('10')
    expect(Array.from(new Uint8Array(await r.arrayBuffer()))).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9])
  })
  it('serves an open-ended range', async () => {
    const { a, info } = await setup()
    const r = await serveAsset(a, `pb-asset://${info.id}.mp4`, 'bytes=95-')
    expect(r.status).toBe(206)
    expect(r.headers.get('content-range')).toBe('bytes 95-99/100')
    expect(Array.from(new Uint8Array(await r.arrayBuffer()))).toEqual([95, 96, 97, 98, 99])
  })
  it('returns 416 for a range past the end', async () => {
    const { a, info } = await setup()
    const r = await serveAsset(a, `pb-asset://${info.id}.mp4`, 'bytes=200-300')
    expect(r.status).toBe(416)
  })
  it('returns 404 for unknown assets and bad urls', async () => {
    const { a } = await setup()
    expect((await serveAsset(a, `pb-asset://${'f'.repeat(64)}.mp4`, null)).status).toBe(404)
    expect((await serveAsset(a, `pb-asset://..%2Fworkspace.json`, null)).status).toBe(404)
  })
})
