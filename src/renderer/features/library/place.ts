import type { LibraryItem, LibraryTarget } from '@shared/api'
import type { LibraryRef, NodeRecord } from '@shared/model'
import { addNodesAt, makeNode } from '../../canvas/actions'
import { notify } from '../../store/notices'
import { sanitizeSvg, svgSize } from './sanitizeSvg'

export function libFileUrl(target: LibraryTarget, file: string): string {
  return `pb-lib://${target}/${file}`
}

/** Size for an icon node: pixel art scales up by whole steps, everything else fits 96..160 px. */
export function iconNodeSize(w: number, h: number, pixel: boolean): { w: number; h: number } {
  if (!w || !h) return { w: 96, h: 96 }
  if (pixel && Math.max(w, h) <= 64) {
    const k = Math.max(1, Math.floor(96 / Math.max(w, h)))
    return { w: w * k, h: h * k }
  }
  const k = Math.min(160 / w, 160 / h, 1)
  const out = { w: Math.round(w * k), h: Math.round(h * k) }
  const m = Math.max(out.w, out.h)
  return m < 48 ? { w: Math.round((out.w * 48) / m), h: Math.round((out.h * 48) / m) } : out
}

export function iconNode(ref: LibraryRef, size = { w: 96, h: 96 }, label?: string): NodeRecord {
  const data: Record<string, unknown> = { ref, labelPos: label ? 'below' : 'none' }
  if (label) data.label = label
  return makeNode('icon', 0, 0, data, size)
}

/** Places a built-in icon. */
export function placeIcon(set: string, name: string, at?: { x: number; y: number }): string[] {
  return addNodesAt([iconNode({ kind: 'icon', set, name })], at)
}

/** Copies a library file into the workspace (so the board is self-contained) and returns its ref. */
export async function refForItem(item: LibraryItem, target: LibraryTarget): Promise<LibraryRef> {
  const res = await fetch(libFileUrl(target, item.file))
  if (!res.ok) throw new Error(`could not read ${item.name}`)
  const bytes = new Uint8Array(await res.arrayBuffer())
  const asset = await window.pb.asset.importBytes(bytes, item.name)
  const ref: LibraryRef = { kind: 'asset', asset }
  if (item.pixel) ref.pixel = true
  void window.pb.library.bump(target, item.id).catch(() => {})
  return ref
}

export async function placeLibraryItem(item: LibraryItem, target: LibraryTarget, at?: { x: number; y: number }): Promise<string[]> {
  try {
    const ref = await refForItem(item, target)
    return addNodesAt([iconNode(ref, iconNodeSize(item.w, item.h, item.pixel))], at)
  } catch (e) {
    notify('error', `Could not place ${item.name}: ${(e as Error).message}`)
    return []
  }
}

/** Places SVG text (pasted, made by an agent, or generated) as a graphic node. */
export function placeSvg(svg: string, at?: { x: number; y: number }, title?: string): string[] {
  const clean = sanitizeSvg(svg)
  if (!clean) {
    notify('warn', 'That SVG has nothing RoadWorks can show.')
    return []
  }
  const sz = svgSize(clean)
  const k = sz ? Math.min(480 / sz.w, 360 / sz.h, 4) : 1
  const size = sz ? { w: Math.max(40, Math.round(sz.w * k)), h: Math.max(40, Math.round(sz.h * k)) } : { w: 320, h: 240 }
  const data: Record<string, unknown> = { svg: clean }
  if (title) data.title = title
  return addNodesAt([makeNode('graphic', 0, 0, data, size)], at)
}

/** Drag payload for library tiles. */
export const LIBRARY_MIME = 'application/x-planboard-library'
export type LibraryDrag = { kind: 'icon'; set: string; name: string } | { kind: 'item'; target: LibraryTarget; item: LibraryItem }
