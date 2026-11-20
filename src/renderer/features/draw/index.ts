import { registerCanvasLayer } from '../../canvas/layers'
import { StrokeSelection } from './StrokeSelection'
import { StyleBar } from './StyleBar'

let done = false

/** Stroke selection box and the drawing style bar. */
export function registerDraw(): void {
  if (done) return
  done = true
  registerCanvasLayer({ id: 'stroke-selection', order: 10, space: 'flow', Component: StrokeSelection })
  registerCanvasLayer({ id: 'stylebar', order: 50, space: 'screen', Component: StyleBar })
}
