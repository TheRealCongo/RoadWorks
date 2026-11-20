import { useEffect, useRef } from 'react'
import { Grid2x2 } from 'lucide-react'
import { createLevel, type LevelData } from '@shared/level/tiled'
import { registerNode } from '../registry'
import type { NodeViewProps } from '../types'
import { renderLevel } from './render'
import { LevelEditor } from './LevelEditor'
import { useLevelImages } from './useImages'
import type { LevelNodeData } from './types'
import './style.css'

/** Small live render of the level, used when no thumbnail has been cached yet. */
function LevelThumb({ level, images }: { level: LevelData; images: Record<string, HTMLImageElement> }): JSX.Element {
  const wrapRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const wrap = wrapRef.current
    if (!wrap) return
    const draw = (): void => {
      const canvas = canvasRef.current
      if (!canvas) return
      const cw = wrap.clientWidth
      const ch = wrap.clientHeight
      if (cw <= 0 || ch <= 0) return
      const dpr = window.devicePixelRatio || 1
      canvas.width = Math.max(1, Math.round(cw * dpr))
      canvas.height = Math.max(1, Math.round(ch * dpr))
      const ctx = canvas.getContext('2d')
      if (!ctx) return
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.clearRect(0, 0, cw, ch)
      const scale = Math.min(cw / (level.width * level.tileW), ch / (level.height * level.tileH))
      const x = (cw - level.width * level.tileW * scale) / 2
      const y = (ch - level.height * level.tileH * scale) / 2
      renderLevel(ctx, level, { x, y, zoom: scale }, { images })
    }
    draw()
    const ro = new ResizeObserver(draw)
    ro.observe(wrap)
    return () => ro.disconnect()
  }, [level, images])
  return (
    <div ref={wrapRef} className="pb-level-thumbwrap">
      <canvas ref={canvasRef} className="pb-level-thumb-canvas" />
    </div>
  )
}

function LevelView({ node, openFocus }: NodeViewProps<LevelNodeData>): JSX.Element {
  const d = node.data
  const images = useLevelImages(d.images)
  return (
    <div className="pb-level" onDoubleClick={openFocus}>
      {d.thumb ? (
        <img className="pb-level-thumb" src={d.thumb} alt="" draggable={false} />
      ) : (
        <LevelThumb level={d.level} images={images} />
      )}
      <div className="pb-level-title">{d.title || 'Level 1'}</div>
      <div className="pb-level-meta">
        {d.level.width} x {d.level.height} tiles
      </div>
    </div>
  )
}

registerNode<LevelNodeData>({
  type: 'level',
  label: 'Level editor',
  icon: Grid2x2,
  category: 'gamedev',
  description: 'A 2D tile map with layers and objects. Exports to Tiled.',
  defaultSize: { w: 520, h: 420 },
  minSize: { w: 240, h: 200 },
  dataVersion: 1,
  heavy: true,
  editable: false,
  createData: () => ({ title: 'Level 1', level: createLevel(32, 24, 32, 32), images: {} }),
  Component: LevelView,
  FocusEditor: LevelEditor,
  toText: (d) => [d.title || 'Level 1', `${d.level.width} x ${d.level.height} tile level`].join('\n')
})
