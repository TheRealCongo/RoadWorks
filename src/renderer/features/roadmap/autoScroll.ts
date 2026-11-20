import { useEffect, type RefObject } from 'react'

/** How a phase with more cards than fit moves on its own. */
export type ScrollMode = 'off' | 'teleprompter' | 'carousel'

export const SCROLL_MODES: { id: ScrollMode; label: string }[] = [
  { id: 'off', label: 'Off' },
  { id: 'teleprompter', label: 'Teleprompter' },
  { id: 'carousel', label: 'Carousel' }
]

const SPEED_PX_S = 22 // teleprompter drift
const HOLD_MS = 2500 // pause at the bottom (and after returning to the top)
const STEP_MS = 3500 // carousel: time on each card
const RESUME_MS = 5000 // quiet time after a manual scroll before it moves again

/** Carousel: where the next step lands. The next card's top below the current position, or back to the start. */
export function nextCarouselTop(cardTops: number[], scrollTop: number, maxTop: number): number {
  if (scrollTop >= maxTop - 2) return 0
  const next = cardTops.find((t) => t > scrollTop + 2)
  return next === undefined ? 0 : Math.min(next, maxTop)
}

/**
 * Moves a scrollable card list by itself. The wheel, a touch, a drag on the scrollbar or keyboard focus
 * hands control to the person; it starts again a few seconds after they stop. Hovering pauses it so a
 * card never slides away under the pointer. Off when the system asks for reduced motion.
 */
export function useAutoScroll(ref: RefObject<HTMLElement | null>, mode: ScrollMode): void {
  useEffect(() => {
    const el = ref.current
    if (!el || mode === 'off') return
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
    let raf = 0
    let last = performance.now()
    let carry = 0
    let pausedUntil = 0
    let hovering = false
    let stage: 'run' | 'hold-end' | 'hold-start' = 'run'
    let stageUntil = 0
    let nextStep = performance.now() + STEP_MS
    const handOver = (): void => {
      pausedUntil = performance.now() + RESUME_MS
      stage = 'run'
      nextStep = pausedUntil + STEP_MS
    }
    const enter = (): void => void (hovering = true)
    const leave = (): void => void (hovering = false)
    const tick = (now: number): void => {
      const dt = Math.min(100, now - last)
      last = now
      const overflow = el.scrollHeight - el.clientHeight
      const busy = hovering || now < pausedUntil || overflow <= 4 || el.contains(document.activeElement)
      if (busy) {
        nextStep = Math.max(nextStep, now + STEP_MS)
      } else if (mode === 'teleprompter') {
        if (stage === 'hold-end' && now >= stageUntil) {
          el.scrollTo({ top: 0, behavior: 'smooth' })
          stage = 'hold-start'
          stageUntil = now + HOLD_MS
        } else if (stage === 'hold-start' && now >= stageUntil) {
          stage = 'run'
        } else if (stage === 'run') {
          if (el.scrollTop >= overflow - 1) {
            stage = 'hold-end'
            stageUntil = now + HOLD_MS
          } else {
            carry += (dt * SPEED_PX_S) / 1000
            const px = Math.floor(carry)
            if (px > 0) {
              carry -= px
              el.scrollTop += px
            }
          }
        }
      } else if (now >= nextStep) {
        const top = el.getBoundingClientRect().top - el.scrollTop
        const tops = Array.from(el.children, (c) => (c as HTMLElement).getBoundingClientRect().top - top)
        el.scrollTo({ top: nextCarouselTop(tops, el.scrollTop, overflow), behavior: 'smooth' })
        nextStep = now + STEP_MS
      }
      raf = requestAnimationFrame(tick)
    }
    el.addEventListener('wheel', handOver, { passive: true })
    el.addEventListener('touchstart', handOver, { passive: true })
    el.addEventListener('pointerdown', handOver)
    el.addEventListener('keydown', handOver)
    el.addEventListener('pointerenter', enter)
    el.addEventListener('pointerleave', leave)
    raf = requestAnimationFrame(tick)
    return () => {
      cancelAnimationFrame(raf)
      el.removeEventListener('wheel', handOver)
      el.removeEventListener('touchstart', handOver)
      el.removeEventListener('pointerdown', handOver)
      el.removeEventListener('keydown', handOver)
      el.removeEventListener('pointerenter', enter)
      el.removeEventListener('pointerleave', leave)
    }
  }, [ref, mode])
}
