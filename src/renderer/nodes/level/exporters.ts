import type { AssetInfo } from '@shared/api'
import type { LevelData, LevelTileset } from '@shared/level/tiled'
import { toTiled, toTilesetJson } from '@shared/level/tiled'
import { notify } from '../../store/notices'
import { renderLevel } from './render'

const safeName = (s: string): string => s.replace(/[<>:"/\\|?*\u0000-\u001f]+/g, '').trim().slice(0, 80) || 'level'

function fail(e: unknown): void {
  notify('error', `Export failed: ${String((e as Error)?.message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')}`)
}

function fitCanvas(width: number, height: number, scale = 1): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width * scale))
  canvas.height = Math.max(1, Math.round(height * scale))
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas 2D is unavailable')
  return { canvas, ctx }
}

function canvasToPngBytes(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) reject(new Error('Could not render PNG'))
      else blob.arrayBuffer().then((buf) => resolve(new Uint8Array(buf)), reject)
    }, 'image/png')
  })
}

/** Renders the level's visible layers at the given scale into a fresh canvas. */
export function renderLevelCanvas(level: LevelData, images: Record<string, HTMLImageElement>, scale = 1): HTMLCanvasElement {
  const { canvas, ctx } = fitCanvas(level.width * level.tileW, level.height * level.tileH, scale)
  renderLevel(ctx, level, { x: 0, y: 0, zoom: scale }, { images })
  return canvas
}

/** Renders a thumbnail PNG data URL capped to maxWidth px wide, or null on failure. */
export function renderThumbDataUrl(level: LevelData, images: Record<string, HTMLImageElement>, maxWidth = 512): string | null {
  try {
    const fullW = level.width * level.tileW
    return renderLevelCanvas(level, images, Math.min(1, maxWidth / fullW)).toDataURL('image/png')
  } catch {
    return null
  }
}

function builtinTilesetPng(ts: LevelTileset): Promise<Uint8Array> {
  const cols = Math.max(1, ts.columns)
  const rows = Math.max(1, Math.ceil(ts.count / cols))
  const { canvas, ctx } = fitCanvas(cols * ts.tileW, rows * ts.tileH)
  for (let i = 0; i < ts.count; i++) {
    ctx.fillStyle = ts.colors?.[i] ?? '#8a8f96'
    ctx.fillRect((i % cols) * ts.tileW, Math.floor(i / cols) * ts.tileH, ts.tileW, ts.tileH)
  }
  return canvasToPngBytes(canvas)
}

async function fetchAssetBytes(asset: AssetInfo | undefined): Promise<Uint8Array> {
  if (!asset) throw new Error('Tileset has no imported image')
  const res = await fetch(window.pb.asset.url(asset.id, asset.ext))
  if (!res.ok) throw new Error(`Could not read asset (${res.status})`)
  return new Uint8Array(await res.arrayBuffer())
}

export async function exportLevelPng(level: LevelData, title: string, images: Record<string, HTMLImageElement>): Promise<void> {
  try {
    const canvas = renderLevelCanvas(level, images, 1)
    const path = await window.pb.app.saveDialog(safeName(title) + '.png', [{ name: 'PNG image', extensions: ['png'] }])
    if (!path) return
    await window.pb.file.writeBytes(path, await canvasToPngBytes(canvas))
    notify('ok', `Saved ${canvas.width} × ${canvas.height} image.`, { label: 'Show file', run: () => void window.pb.app.showItemInFolder(path) })
  } catch (e) {
    fail(e)
  }
}

export async function exportLevelTmj(level: LevelData, title: string, images: Record<string, AssetInfo>): Promise<void> {
  try {
    const mapName = safeName(title)
    const mapPath = await window.pb.app.saveDialog(mapName + '.tmj', [{ name: 'Tiled map', extensions: ['tmj'] }])
    if (!mapPath) return
    const sources = level.tilesets.map((ts) => `${mapName}-${safeName(ts.name)}.tsj`)
    await window.pb.file.writeText(mapPath, JSON.stringify(toTiled(level, sources), null, 2))
    for (const ts of level.tilesets) {
      const base = `${mapName}-${safeName(ts.name)}`
      const tsjPath = await window.pb.app.saveDialog(base + '.tsj', [{ name: 'Tiled tileset', extensions: ['tsj'] }])
      if (!tsjPath) continue
      const pngName = `${base}.png`
      await window.pb.file.writeText(tsjPath, JSON.stringify(toTilesetJson(ts, pngName), null, 2))
      const pngPath = await window.pb.app.saveDialog(pngName, [{ name: 'PNG image', extensions: ['png'] }])
      if (!pngPath) continue
      const bytes = ts.kind === 'builtin' ? await builtinTilesetPng(ts) : await fetchAssetBytes(images[ts.imageAssetId ?? ts.id])
      await window.pb.file.writeBytes(pngPath, bytes)
    }
    notify('ok', 'Saved Tiled map.', { label: 'Show file', run: () => void window.pb.app.showItemInFolder(mapPath) })
  } catch (e) {
    fail(e)
  }
}

export async function exportLevelJson(level: LevelData, title: string): Promise<void> {
  try {
    const path = await window.pb.app.saveDialog(safeName(title) + '.json', [{ name: 'RoadWorks JSON', extensions: ['json'] }])
    if (!path) return
    await window.pb.file.writeText(path, JSON.stringify(level, null, 2))
    notify('ok', 'Saved RoadWorks JSON.', { label: 'Show file', run: () => void window.pb.app.showItemInFolder(path) })
  } catch (e) {
    fail(e)
  }
}
