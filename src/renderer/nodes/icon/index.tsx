import { useState, useSyncExternalStore } from 'react'
import { Shapes } from 'lucide-react'
import type { LibraryRef } from '@shared/model'
import { NODE_DEFAULTS } from '@shared/nodeDefaults'
import { registerNode } from '../registry'
import type { NodeViewProps } from '../types'
import { LiveInput } from '../../ui/LiveInput'
import { assetUrl } from '../media/assets'
import { iconUrl } from '../../features/library/iconResolver'
import { onIconResolverChange } from '../../features/library/refs'
import { NODE_COLORS } from '../../canvas/menus'
import './style.css'

interface IconData {
  ref: LibraryRef
  color?: string
  label?: string
  labelPos: 'below' | 'right' | 'none'
  pixelated?: boolean
}

let tick = 0
onIconResolverChange(() => { tick++ })
const useTick = (): number => useSyncExternalStore(onIconResolverChange, () => tick, () => tick)

export function refName(ref: LibraryRef): string {
  return ref.kind === 'icon' ? ref.name.replace(/-/g, ' ') : ref.asset.name.replace(/\.[a-z0-9]+$/i, '')
}

function IconView({ node, selected, editing, setEditing, update }: NodeViewProps<IconData>): JSX.Element {
  useTick()
  const d = node.data
  const [colors, setColors] = useState(false)
  const url = d.ref.kind === 'icon' ? iconUrl(d.ref.set, d.ref.name, d.color) : assetUrl(d.ref.asset)
  const pixel = d.pixelated || (d.ref.kind === 'asset' && d.ref.pixel)
  const label = d.labelPos !== 'none' || editing
  return (
    <div className={`pb-icon label-${editing && d.labelPos === 'none' ? 'below' : d.labelPos}`}>
      <div className="pb-icon-img">
        {url ? <img src={url} alt={refName(d.ref)} draggable={false} style={{ imageRendering: pixel ? 'pixelated' : undefined }} /> : <div className="pb-icon-missing" />}
      </div>
      {label && (
        <div className="pb-icon-label">
          {editing ? (
            <LiveInput
              className="nodrag"
              autoFocus
              value={d.label ?? ''}
              placeholder="Label"
              onValue={(v) => update((x) => { x.label = v; if (x.labelPos === 'none') x.labelPos = 'below' }, 'icon-label:' + node.id)}
              onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter' || e.key === 'Escape') setEditing(false) }}
            />
          ) : (
            <span>{d.label}</span>
          )}
        </div>
      )}
      {selected && d.ref.kind === 'icon' && !editing && (
        <div className="pb-icon-tools nodrag">
          <button className="pb-icon-btn" title="Icon colour" onClick={() => setColors((v) => !v)} style={{ color: d.color ?? 'var(--pb-text)' }}>
            ●
          </button>
          {colors && (
            <div className="pb-icon-colors">
              {[undefined, ...NODE_COLORS].map((c) => (
                <button key={c ?? 'none'} className={`pb-swatch ${c ? '' : 'none'} ${d.color === c ? 'on' : ''}`} style={c ? { background: c } : undefined} onClick={() => { update((x) => { if (c) x.color = c; else delete x.color }); setColors(false) }} />
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

registerNode<IconData>({
  type: 'icon',
  label: 'Icon',
  icon: Shapes,
  category: 'media',
  description: 'An icon, glyph or picture from the library (press I).',
  defaultSize: { w: 96, h: 96 },
  minSize: { w: 16, h: 16 },
  dataVersion: 1,
  keepAspect: true,
  createData: NODE_DEFAULTS.icon as () => IconData,
  Component: IconView,
  toText: (d) => d.label || refName(d.ref),
  assetRefs: (d) => (d.ref.kind === 'asset' ? [d.ref.asset.id] : [])
})
