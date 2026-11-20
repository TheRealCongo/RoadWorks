import { create } from 'zustand'

export interface Notice {
  id: number
  kind: 'info' | 'ok' | 'warn' | 'error'
  text: string
  action?: { label: string; run(): void }
  /** ms; 0 = sticky */
  ttl: number
}

interface NoticeState {
  notices: Notice[]
  push(n: Omit<Notice, 'id' | 'ttl'> & { ttl?: number }): number
  dismiss(id: number): void
}

let seq = 1

export const useNotices = create<NoticeState>((set, get) => ({
  notices: [],
  push(n) {
    const id = seq++
    const ttl = n.ttl ?? (n.kind === 'error' ? 0 : 4500)
    // Keep the stack short: drop the oldest non-error notices beyond three.
    let list = [...get().notices, { ...n, id, ttl }]
    while (list.length > 3) {
      const i = list.findIndex((x) => x.kind !== 'error')
      list.splice(i === -1 ? 0 : i, 1)
    }
    set({ notices: list })
    if (ttl > 0) setTimeout(() => get().dismiss(id), ttl)
    return id
  },
  dismiss(id) {
    set({ notices: get().notices.filter((x) => x.id !== id) })
  }
}))

export const notify = (kind: Notice['kind'], text: string, action?: Notice['action']): number =>
  useNotices.getState().push({ kind, text, action })
