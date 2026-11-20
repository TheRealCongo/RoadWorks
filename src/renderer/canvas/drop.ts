import type { AssetInfo } from '@shared/api'
import type { NodeRecord } from '@shared/model'
import { allNodeDefs, getNodeDef } from '../nodes/registry'
import type { DroppedFile } from '../nodes/types'
import { addNodeOfType, addNodesAt, insertCopies, makeNode } from './actions'
import { notify } from '../store/notices'
import { CLIP_PREFIX, parseClip } from './clipboard'
import { insertionPoint } from './flowApi'

const URL_RE = /^(https?:\/\/)[^\s]+$/i

/** Offers dropped content to node types in priority order; falls back to a file node for assets. */
export function nodeForDropped(f: DroppedFile): NodeRecord | null {
  const defs = allNodeDefs()
    .filter((d) => d.fromDrop)
    .sort((a, b) => (b.dropPriority ?? 0) - (a.dropPriority ?? 0))
  for (const d of defs) {
    const data = d.fromDrop!(f)
    if (data) return makeNode(d.type, 0, 0, data)
  }
  if (f.asset && getNodeDef('file')) return makeNode('file', 0, 0, { asset: f.asset })
  return null
}

export async function importFiles(files: File[]): Promise<AssetInfo[]> {
  const out: AssetInfo[] = []
  const onDisk = await window.pb.asset.importFiles(files)
  for (let i = 0; i < files.length; i++) {
    const file = files[i]
    const got = onDisk[i]
    if (got) {
      out.push(got)
    } else {
      const bytes = new Uint8Array(await file.arrayBuffer())
      const ext = file.type.split('/')[1]?.replace('jpeg', 'jpg').replace('svg+xml', 'svg') ?? 'bin'
      const name = file.name && file.name !== 'image.png' ? file.name : `pasted-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.${ext}`
      out.push(await window.pb.asset.importBytes(bytes, name))
    }
  }
  return out
}

export async function placeFiles(files: File[], at?: { x: number; y: number }): Promise<void> {
  if (files.length === 0) return
  try {
    const assets = await importFiles(files)
    const nodes = assets.map((a) => nodeForDropped({ name: a.name, mime: a.mime, asset: a })).filter(Boolean) as NodeRecord[]
    if (nodes.length) addNodesAt(nodes, at)
  } catch (err) {
    notify('error', `Could not add the file: ${(err as Error).message}`)
  }
}

export function placeText(text: string, at?: { x: number; y: number }): void {
  const t = text.trim()
  if (!t) return
  if (t.startsWith(CLIP_PREFIX)) {
    const clip = parseClip(t)
    // Without a drop point, paste where the pointer is (or the middle of the view), never on top of the originals.
    if (clip?.strokes?.length && clip.nodes.length === 0) {
      void import('../features/draw/strokeActions').then((m) => m.pasteStrokes(clip.strokes!, at ?? insertionPoint()))
      return
    }
    if (clip) insertCopies(clip, { at: at ?? insertionPoint() })
    return
  }
  const f: DroppedFile = URL_RE.test(t) ? { name: t, mime: 'text/uri-list', url: t } : { name: 'text', mime: 'text/plain', text: t }
  const n = nodeForDropped(f)
  if (n) addNodesAt([n], at)
}

export async function handleDataTransfer(dt: DataTransfer, at: { x: number; y: number }): Promise<void> {
  const lib = dt.getData('application/x-planboard-library')
  if (lib) {
    const { placeIcon, placeLibraryItem } = await import('../features/library/place')
    try {
      const d = JSON.parse(lib)
      if (d.kind === 'icon') placeIcon(d.set, d.name, at)
      else if (d.kind === 'item') await placeLibraryItem(d.item, d.target, at)
    } catch {
      /* not ours */
    }
    return
  }
  const nodeType = dt.getData('application/x-planboard-node')
  if (nodeType) {
    addNodeOfType(nodeType, at)
    return
  }
  const files = Array.from(dt.files ?? [])
  if (files.length) return placeFiles(files, at)
  const uri = dt.getData('text/uri-list')
  if (uri) return placeText(uri.split('\n').find((l) => l && !l.startsWith('#')) ?? '', at)
  const text = dt.getData('text/plain')
  if (text) placeText(text, at)
}
