import type { ReminderItem } from '../shared/api'

export const MAX_DELAY = 2147483647
const REARM_DELAY = 24 * 60 * 60 * 1000

/** Arms one timer per due reminder, re-arming long-range items daily. */
export class ReminderScheduler {
  private items: ReminderItem[] = []
  private timers: ReturnType<typeof setTimeout>[] = []

  constructor(
    private readonly fire: (item: ReminderItem) => void,
    private readonly now: () => number = Date.now,
    private readonly setT: typeof setTimeout = setTimeout,
    private readonly clearT: typeof clearTimeout = clearTimeout
  ) {}

  /** Replace every existing timer with timers for `items`. */
  schedule(items: ReminderItem[]): void {
    this.clearTimers()

    const earliest = new Map<string, { item: ReminderItem; time: number }>()
    for (const item of items) {
      const time = Date.parse(item.at)
      if (Number.isNaN(time)) continue
      if (time <= this.now()) continue
      const current = earliest.get(item.taskId)
      if (!current || time < current.time) earliest.set(item.taskId, { item, time })
    }
    this.items = Array.from(earliest.values())
      .sort((a, b) => a.time - b.time)
      .map((entry) => entry.item)

    let needsRearm = false
    const base = this.now()
    for (const item of this.items) {
      const delay = Date.parse(item.at) - base
      if (delay <= MAX_DELAY) {
        this.timers.push(
          this.setT(() => {
            this.fire(item)
            this.items = this.items.filter((pending) => pending !== item)
          }, delay)
        )
      } else {
        needsRearm = true
      }
    }
    if (needsRearm) {
      this.timers.push(
        this.setT(() => {
          this.schedule(this.pending())
        }, REARM_DELAY)
      )
    }
  }

  /** Items that have not fired yet, sorted by their time. */
  pending(): ReminderItem[] {
    return [...this.items].sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
  }

  /** Clear every timer and forget all pending items. */
  dispose(): void {
    this.clearTimers()
    this.items = []
  }

  private clearTimers(): void {
    for (const timer of this.timers) this.clearT(timer)
    this.timers = []
  }
}
