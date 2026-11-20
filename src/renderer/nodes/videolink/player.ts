import { create } from 'zustand'

/** What bookmarks need from whichever player is showing: the current time, and seeking. */
export interface PlayerControl {
  currentTime(): number | null
  seek(t: number): void
}

/** Only one embedded player plays at a time. */
export const usePlaying = create<{ nodeId: string | null; startAt: number | null; play(nodeId: string, at?: number | null): void; stop(): void }>((set) => ({
  nodeId: null,
  startAt: null,
  play: (nodeId, at = null) => set({ nodeId, startAt: at }),
  stop: () => set({ nodeId: null, startAt: null })
}))

const controls = new Map<string, PlayerControl>()

export function registerControl(nodeId: string, c: PlayerControl): () => void {
  controls.set(nodeId, c)
  return () => {
    if (controls.get(nodeId) === c) controls.delete(nodeId)
  }
}

export function controlFor(nodeId: string): PlayerControl | null {
  return controls.get(nodeId) ?? null
}

/**
 * Talks to a YouTube embed (enablejsapi=1) over postMessage. YouTube pushes `infoDelivery`
 * messages with currentTime once we send "listening".
 */
export function youtubeControl(frame: () => HTMLIFrameElement | null): { control: PlayerControl; onMessage(e: MessageEvent): void; hello(): void } {
  let time: number | null = null
  const post = (msg: unknown): void => frame()?.contentWindow?.postMessage(JSON.stringify(msg), '*')
  return {
    control: {
      currentTime: () => time,
      seek: (t) => {
        post({ event: 'command', func: 'seekTo', args: [t, true] })
        post({ event: 'command', func: 'playVideo', args: [] })
        time = t
      }
    },
    hello: () => post({ event: 'listening', id: 1, channel: 'widget' }),
    onMessage: (e) => {
      if (e.source !== frame()?.contentWindow) return
      try {
        const d = typeof e.data === 'string' ? JSON.parse(e.data) : e.data
        const t = d?.info?.currentTime
        if (typeof t === 'number') time = t
      } catch {
        /* not ours */
      }
    }
  }
}

/** Talks to a Vimeo player (player.js postMessage API). */
export function vimeoControl(frame: () => HTMLIFrameElement | null): { control: PlayerControl; onMessage(e: MessageEvent): void; hello(): void } {
  let time: number | null = null
  const post = (msg: unknown): void => frame()?.contentWindow?.postMessage(JSON.stringify(msg), 'https://player.vimeo.com')
  return {
    control: {
      currentTime: () => time,
      seek: (t) => {
        post({ method: 'setCurrentTime', value: t })
        post({ method: 'play' })
        time = t
      }
    },
    hello: () => {
      post({ method: 'addEventListener', value: 'timeupdate' })
      post({ method: 'addEventListener', value: 'playProgress' })
    },
    onMessage: (e) => {
      if (e.source !== frame()?.contentWindow) return
      try {
        const d = typeof e.data === 'string' ? JSON.parse(e.data) : e.data
        const s = d?.data?.seconds
        if ((d?.event === 'timeupdate' || d?.event === 'playProgress') && typeof s === 'number') time = s
        if (d?.event === 'ready') post({ method: 'addEventListener', value: 'timeupdate' })
      } catch {
        /* not ours */
      }
    }
  }
}

/** A plain <video> element. */
export function elementControl(el: () => HTMLVideoElement | null): PlayerControl {
  return {
    currentTime: () => el()?.currentTime ?? null,
    seek: (t) => {
      const v = el()
      if (!v) return
      v.currentTime = t
      void v.play().catch(() => {})
    }
  }
}
