import type { AssetInfo } from '@shared/api'
import type { VideoProvider, VideoRef } from '@shared/video'
import { getNodeDef } from '../registry'
import { useWorkspace } from '../../store/workspace'
import type { Bookmark } from './Bookmarks'

export interface VideoLinkData {
  url: string
  provider: VideoProvider
  videoId?: string
  listId?: string
  start?: number
  title?: string
  channel?: string
  thumb: AssetInfo | null
  bookmarks: Bookmark[]
  fetchedAt?: string
}

/** Data for a video link from a parsed URL. */
export function videoDataFromRef(url: string, ref: VideoRef): VideoLinkData {
  const d: VideoLinkData = { url, provider: ref.provider, thumb: null, bookmarks: [] }
  if (ref.videoId) d.videoId = ref.videoId
  if (ref.listId) d.listId = ref.listId
  if (ref.start !== undefined) d.start = ref.start
  return d
}

/** Turns a node into another type in place (same id, position and width), as one undo step. */
export function convertNode(boardId: string, nodeId: string, type: string, data: unknown, h?: number): void {
  const def = getNodeDef(type)
  useWorkspace.getState().change(boardId, (b) => {
    const n = b.nodes.find((x) => x.id === nodeId)
    if (!n) return
    n.type = type
    n.data = data
    n.dataVersion = def?.dataVersion ?? 1
    if (h) n.h = h
  })
}

