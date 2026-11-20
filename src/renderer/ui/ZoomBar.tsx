import { useStore } from '@xyflow/react'
import { Minus, Plus, Maximize, Grid3x3, Map, PenLine } from 'lucide-react'
import { fitAll, zoomBy, zoomTo } from '../canvas/actions'
import { useSettings } from '../store/settings'

export function ZoomBar(): JSX.Element {
  const zoom = useStore((s) => s.transform[2])
  const settings = useSettings((s) => s.settings)
  const set = useSettings((s) => s.set)
  return (
    <div className="pb-zoombar">
      <button className="pb-icon-btn" title="Zoom out" onClick={() => zoomBy(0.8)}>
        <Minus size={14} />
      </button>
      <button className="pb-zoom-val" title="Reset to 100%" onClick={() => zoomTo(1)}>
        {Math.round(zoom * 100)}%
      </button>
      <button className="pb-icon-btn" title="Zoom in" onClick={() => zoomBy(1.25)}>
        <Plus size={14} />
      </button>
      <button className="pb-icon-btn" title="Fit everything (1)" onClick={fitAll}>
        <Maximize size={14} />
      </button>
      <span className="pb-zoom-sep" />
      <button className={`pb-icon-btn ${settings.gridSnap ? 'on' : ''}`} title="Snap to grid (G)" onClick={() => void set({ gridSnap: !settings.gridSnap })}>
        <Grid3x3 size={14} />
      </button>
      <button className={`pb-icon-btn ${settings.showMinimap ? 'on' : ''}`} title="Minimap" onClick={() => void set({ showMinimap: !settings.showMinimap })}>
        <Map size={14} />
      </button>
      <button
        className={`pb-icon-btn ${settings.drawingLayerVisible ? 'on' : ''}`}
        title="Show drawings"
        onClick={() => void set({ drawingLayerVisible: !settings.drawingLayerVisible })}
      >
        <PenLine size={14} />
      </button>
    </div>
  )
}
