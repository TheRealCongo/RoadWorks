import type { FC } from 'react'

/**
 * Extra layers drawn inside the canvas (stroke selection boxes, comment pins, the comment tool).
 * 'flow' layers sit in board coordinates and pan/zoom with the board; 'screen'
 * layers are absolutely positioned over the canvas in screen pixels.
 */
export interface CanvasLayerDef {
  id: string
  order: number
  space: 'flow' | 'screen'
  Component: FC<{ boardId: string }>
}

const layers = new Map<string, CanvasLayerDef>()

export function registerCanvasLayer(d: CanvasLayerDef): void {
  layers.set(d.id, d)
}

export function canvasLayers(): CanvasLayerDef[] {
  return [...layers.values()].sort((a, b) => a.order - b.order)
}
