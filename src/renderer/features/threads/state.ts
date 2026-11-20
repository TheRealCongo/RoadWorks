import { create } from 'zustand'
import type { Thread } from '@shared/model'
import { me } from './mentions'

/** Which thread popover or new-comment composer is open. */
export interface ThreadUi {
  open: { boardId: string; threadId: string } | null
  composer: { boardId: string; anchor: Thread['anchor'] } | null
  showResolved: boolean
  openThread(boardId: string, threadId: string): void
  startComposer(boardId: string, anchor: Thread['anchor']): void
  close(): void
  setShowResolved(on: boolean): void
}

export const useThreadUi = create<ThreadUi>((set) => ({
  open: null,
  composer: null,
  showResolved: false,
  openThread: (boardId, threadId) => {
    set({ open: { boardId, threadId }, composer: null })
    markRead(threadId)
  },
  startComposer: (boardId, anchor) => set({ composer: { boardId, anchor }, open: null }),
  close: () => set({ open: null, composer: null }),
  setShowResolved: (on) => set({ showResolved: on })
}))

/** Per-client read times (userData/threads-read.json). */
export const useReadState = create<{ read: Record<string, string>; loaded: boolean }>(() => ({ read: {}, loaded: false }))

export async function loadReadState(): Promise<void> {
  try {
    const read = await window.pb.threads.getRead()
    useReadState.setState({ read, loaded: true })
  } catch {
    useReadState.setState({ loaded: true })
  }
}

export function markRead(threadId: string, at = new Date().toISOString()): void {
  useReadState.setState((s) => ({ read: { ...s.read, [threadId]: at } }))
  void window.pb.threads.setRead(threadId, at).catch(() => {})
}

/** Unread: the latest comment by someone else is newer than when I last opened the thread. */
export function isUnread(t: Thread, read: Record<string, string>, myId = me().id): boolean {
  const last = [...t.comments].reverse().find((c) => !c.deleted && c.author.id !== myId)
  if (!last) return false
  const seen = read[t.id]
  return !seen || seen < last.createdAt
}

export function relTime(iso: string, now = Date.now()): string {
  const t = Date.parse(iso)
  if (Number.isNaN(t)) return ''
  const s = Math.max(0, Math.round((now - t) / 1000))
  if (s < 45) return 'just now'
  const m = Math.round(s / 60)
  if (m < 60) return `${m} min ago`
  const h = Math.round(m / 60)
  if (h < 24) return `${h} h ago`
  const d = Math.round(h / 24)
  if (d < 7) return `${d} d ago`
  return new Date(t).toLocaleDateString()
}

export function initial(name: string): string {
  return (name.trim()[0] ?? '?').toUpperCase()
}
