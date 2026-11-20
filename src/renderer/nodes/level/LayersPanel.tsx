import { ChevronDown, ChevronUp, Eye, EyeOff, Lock, Plus, Trash2, Unlock } from 'lucide-react'
import { newId } from '@shared/ids'
import type { LevelData, LevelLayer } from '@shared/level/tiled'
import { LiveInput } from '../../ui/LiveInput'
import { confirmDialog } from '../../ui/dialogs'
import type { LevelNodeData } from './types'

interface LayersPanelProps {
  level: LevelData
  selectedLayerId: string
  onSelect(id: string): void
  update(fn: (d: LevelNodeData) => void, mergeKey?: string): void
}

export function LayersPanel({ level, selectedLayerId, onSelect, update }: LayersPanelProps): JSX.Element {
  const patch = (id: string, fn: (l: LevelLayer) => void, mergeKey?: string): void =>
    update((d) => {
      const l = d.level.layers.find((x) => x.id === id)
      if (l) fn(l)
    }, mergeKey)

  const move = (id: string, dir: -1 | 1): void =>
    update((d) => {
      const layers = d.level.layers
      const i = layers.findIndex((l) => l.id === id)
      const j = i + dir
      if (i < 0 || j < 0 || j >= layers.length) return
      const [l] = layers.splice(i, 1)
      layers.splice(j, 0, l)
    })

  const add = (kind: 'tiles' | 'objects'): void => {
    const id = newId()
    update((d) => {
      d.level.layers.push({
        id,
        name: kind === 'tiles' ? `Layer ${d.level.layers.length + 1}` : `Objects ${d.level.layers.length + 1}`,
        kind,
        visible: true,
        locked: false,
        opacity: 1,
        ...(kind === 'tiles' ? { tiles: new Array<number>(d.level.width * d.level.height).fill(0) } : { objects: [] })
      })
    })
    onSelect(id)
  }

  const remove = async (layer: LevelLayer): Promise<void> => {
    if (!(await confirmDialog(`Delete layer “${layer.name}”?`, { okLabel: 'Delete', danger: true, body: 'You can undo this with Ctrl+Z.' }))) return
    update((d) => {
      d.level.layers = d.level.layers.filter((l) => l.id !== layer.id)
    })
  }

  return (
    <div>
      {level.layers.map((layer, i) => (
        <div
          key={layer.id}
          className={`pb-level-layer ${layer.id === selectedLayerId ? 'on' : ''}`}
          onClick={() => onSelect(layer.id)}
        >
          <button
            type="button"
            className={`iconbtn ${layer.visible ? '' : 'off'}`}
            title={layer.visible ? 'Hide layer' : 'Show layer'}
            onClick={(e) => {
              e.stopPropagation()
              patch(layer.id, (l) => {
                l.visible = !l.visible
              })
            }}
          >
            {layer.visible ? <Eye size={14} /> : <EyeOff size={14} />}
          </button>
          <button
            type="button"
            className={`iconbtn ${layer.locked ? '' : 'off'}`}
            title={layer.locked ? 'Unlock layer' : 'Lock layer'}
            onClick={(e) => {
              e.stopPropagation()
              patch(layer.id, (l) => {
                l.locked = !l.locked
              })
            }}
          >
            {layer.locked ? <Lock size={14} /> : <Unlock size={14} />}
          </button>
          <span className="name">
            <LiveInput
              value={layer.name}
              onValue={(v) => patch(layer.id, (l) => (l.name = v), 'layer-name:' + layer.id)}
              onClick={(e) => e.stopPropagation()}
            />
          </span>
          <span className="kind">{layer.kind}</span>
          <span className="opacity" title={`Opacity ${Math.round(layer.opacity * 100)}%`}>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={layer.opacity}
              onClick={(e) => e.stopPropagation()}
              onChange={(e) => patch(layer.id, (l) => (l.opacity = Number(e.target.value)), 'layer-opacity:' + layer.id)}
            />
          </span>
          <button type="button" className="iconbtn" title="Move up" disabled={i === 0} onClick={(e) => { e.stopPropagation(); move(layer.id, -1) }}>
            <ChevronUp size={14} />
          </button>
          <button type="button" className="iconbtn" title="Move down" disabled={i === level.layers.length - 1} onClick={(e) => { e.stopPropagation(); move(layer.id, 1) }}>
            <ChevronDown size={14} />
          </button>
          <button type="button" className="iconbtn danger" title="Delete layer" onClick={(e) => { e.stopPropagation(); void remove(layer) }}>
            <Trash2 size={14} />
          </button>
        </div>
      ))}
      <div className="pb-level-add">
        <button type="button" onClick={() => add('tiles')}>
          <Plus size={13} /> Tile layer
        </button>
        <button type="button" onClick={() => add('objects')}>
          <Plus size={13} /> Object layer
        </button>
      </div>
    </div>
  )
}
