import type { EdgeRecord, NodeRecord, Stroke } from '@shared/model'
import { useWorkspace } from '../store/workspace'
import { collectSelection, deleteSelection } from './actions'

export const CLIP_PREFIX = 'planboard-clip:v1:'

export interface Clip {
  nodes: NodeRecord[]
  edges: EdgeRecord[]
  /** Drawing-layer strokes (copied from the stroke selection). */
  strokes?: Stroke[]
}

export function parseClip(text: string): Clip | null {
  if (!text.startsWith(CLIP_PREFIX)) return null
  try {
    const c = JSON.parse(text.slice(CLIP_PREFIX.length))
    if (!Array.isArray(c.nodes) || !Array.isArray(c.edges)) return null
    if (c.strokes !== undefined && !Array.isArray(c.strokes)) return null
    return c
  } catch {
    return null
  }
}

export async function copySelection(cut = false): Promise<void> {
  const s = useWorkspace.getState()
  const b = s.currentBoardId ? s.boards[s.currentBoardId] : null
  if (!b || s.selection.length === 0) return
  const clip = collectSelection(b, s.selection)
  await navigator.clipboard.writeText(CLIP_PREFIX + JSON.stringify(clip))
  if (cut) deleteSelection()
}
