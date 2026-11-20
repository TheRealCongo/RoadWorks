import type { Status } from '@shared/roadmap/model'

export interface TrackCard {
  id: string
  s: Status
  t: string
  d: string
  tag: string
  bag: string[]
  /** A board in this workspace that documents the card. */
  board?: string
}
export interface TrackPhase {
  id: string
  future: boolean
  when: string
  name: string
  note: string
  cards: TrackCard[]
}

