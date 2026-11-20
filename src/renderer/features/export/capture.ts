import type { Board } from '@shared/model'
import { flow } from '../../canvas/flowApi'
import { absoluteRect, nodeMap } from '../../store/boardOps'
import { boundsOf, type Rect } from '../../canvas/geometry'
import { useWorkspace } from '../../store/workspace'
import { strokePolyline } from '../draw/strokes'

const MAX_SIDE = 16000
const MAX_AREA = 200_000_000

const frame = (): Promise<void> => new Promise((r) => requestAnimationFrame(() => r()))
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

export function boardBounds(b: Board, ids?: string[]): Rect | null {
  const map = nodeMap(b)
  const nodes = ids ? b.nodes.filter((n) => ids.includes(n.id)) : b.nodes.filter((n) => !n.parentId)
  const rects = nodes.map((n) => absoluteRect(b, n.id, map))
  if (!ids) {
    for (const s of b.strokes) {
      const pts = strokePolyline(s)
      if (!pts.length) continue
      const xs = pts.map((p) => p[0])
      const ys = pts.map((p) => p[1])
      const pad = s.size
      rects.push({ x: Math.min(...xs) - pad, y: Math.min(...ys) - pad, w: Math.max(...xs) - Math.min(...xs) + pad * 2, h: Math.max(...ys) - Math.min(...ys) + pad * 2 })
    }
  }
  return boundsOf(rects)
}

export function frameRect(b: Board, frameId: string): Rect | null {
  const map = nodeMap(b)
  return map.has(frameId) ? absoluteRect(b, frameId, map) : null
}

/**
 * Renders a board region to PNG bytes by moving the live canvas across it tile by tile and
 * capturing each tile with Electron (exactly what is on screen: fonts, images, 3D, web pages).
 */
export async function captureRegion(region: Rect, scale: number, pad = 24): Promise<{ bytes: Uint8Array; width: number; height: number }> {
  const rf = flow()
  const el = document.querySelector('.pb-canvas .react-flow') as HTMLElement | null
  if (!rf || !el) throw new Error('Open a board first')
  const r = { x: region.x - pad, y: region.y - pad, w: region.w + pad * 2, h: region.h + pad * 2 }
  const dpr = window.devicePixelRatio || 1
  let s = scale
  // Keep the output within canvas limits.
  while ((r.w * s * dpr > MAX_SIDE || r.h * s * dpr > MAX_SIDE || r.w * r.h * s * s * dpr * dpr > MAX_AREA) && s > 0.1) s *= 0.8
  const outW = Math.round(r.w * s * dpr)
  const outH = Math.round(r.h * s * dpr)
  const box = el.getBoundingClientRect()
  const tileW = Math.floor(box.width)
  const tileH = Math.floor(box.height)
  const zoom = s
  const flowPerTileW = tileW / zoom
  const flowPerTileH = tileH / zoom
  const cols = Math.ceil(r.w / flowPerTileW)
  const rows = Math.ceil(r.h / flowPerTileH)

  const canvas = document.createElement('canvas')
  canvas.width = outW
  canvas.height = outH
  const ctx = canvas.getContext('2d')!
  const saved = rf.getViewport()
  const root = document.documentElement
  root.classList.add('pb-exporting')
  useWorkspace.setState({ exporting: true })
  try {
    await frame()
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) {
        const fx = r.x + col * flowPerTileW
        const fy = r.y + row * flowPerTileH
        await rf.setViewport({ x: -fx * zoom, y: -fy * zoom, zoom }, { duration: 0 })
        await frame()
        await frame()
        await sleep(row === 0 && col === 0 ? 260 : 90)
        const wFlow = Math.min(flowPerTileW, r.x + r.w - fx)
        const hFlow = Math.min(flowPerTileH, r.y + r.h - fy)
        const png = await window.pb.app.capturePage({ x: box.left, y: box.top, width: Math.ceil(wFlow * zoom), height: Math.ceil(hFlow * zoom) })
        const bmp = await createImageBitmap(new Blob([png as BlobPart], { type: 'image/png' }))
        ctx.drawImage(bmp, Math.round(col * flowPerTileW * zoom * dpr), Math.round(row * flowPerTileH * zoom * dpr))
        bmp.close()
      }
    }
  } finally {
    await rf.setViewport(saved, { duration: 0 })
    root.classList.remove('pb-exporting')
    useWorkspace.setState({ exporting: false })
  }
  const blob: Blob = await new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('Image too large'))), 'image/png'))
  return { bytes: new Uint8Array(await blob.arrayBuffer()), width: outW, height: outH }
}
