import type { ReactFlowInstance } from '@xyflow/react'

/** The mounted canvas's React Flow instance, for actions outside React. */
let instance: ReactFlowInstance | null = null
let lastPointer: { x: number; y: number } | null = null

export function setFlowInstance(i: ReactFlowInstance | null): void {
  instance = i
}

export function flow(): ReactFlowInstance | null {
  return instance
}

export function setLastPointer(p: { x: number; y: number } | null): void {
  lastPointer = p
}

/** Where new content goes: last pointer position on the canvas, else viewport center (flow coords). */
export function insertionPoint(): { x: number; y: number } {
  if (lastPointer) return lastPointer
  const f = instance
  if (!f) return { x: 0, y: 0 }
  const el = document.querySelector('.react-flow') as HTMLElement | null
  const r = el?.getBoundingClientRect()
  if (!r) return { x: 0, y: 0 }
  return f.screenToFlowPosition({ x: r.left + r.width / 2, y: r.top + r.height / 2 })
}
