import type { Board } from '@shared/model'
import { getNodeDef } from '../../nodes/registry'

export function nodeText(type: string, data: unknown): string {
  const def = getNodeDef(type)
  try {
    return def ? def.toText(data) : ''
  } catch {
    return ''
  }
}

/** Ids of nodes on a board whose text contains every word of the query. */
export function matchNodeIds(b: Board, q: string): Set<string> {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean)
  const out = new Set<string>()
  for (const n of b.nodes) {
    const text = nodeText(n.type, n.data).toLowerCase()
    if (words.every((w) => text.includes(w))) out.add(n.id)
  }
  return out
}
