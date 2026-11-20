import { memo } from 'react'
import { mToPx } from '@shared/map/geo'
import type { MapData, MapItem, Pt } from './model'
import { centroid, metresPerPx } from './model'
import { renderSymbol } from './symbols'

const AREA_PREFIX: Record<string, string> = { objective: 'OBJ ', ao: 'AO ', nai: 'NAI ', zone: '' }
const LINE_PREFIX: Record<string, string> = { route: '', phase: 'PL ', boundary: '', axis: 'AXIS ' }

function Halo({ x, y, text, size, color, anchor = 'middle', bold = true }: { x: number; y: number; text: string; size: number; color: string; anchor?: 'start' | 'middle' | 'end'; bold?: boolean }): JSX.Element {
  return (
    <text x={x} y={y} fontSize={size} fill={color} textAnchor={anchor} dominantBaseline="middle" fontFamily="'Barlow Semi Condensed', sans-serif" fontWeight={bold ? 700 : 500} stroke="rgba(255,255,255,0.9)" strokeWidth={size * 0.22} paintOrder="stroke" strokeLinejoin="round">
      {text}
    </text>
  )
}

const ItemView = memo(function ItemView({ it, k, mpp, selected }: { it: MapItem; k: number; mpp: number; selected: boolean }): JSX.Element {
  const sel = selected ? { filter: 'drop-shadow(0 0 3px #f2c14e) drop-shadow(0 0 2px #f2c14e)' } : undefined
  switch (it.kind) {
    case 'symbol': {
      const r = renderSymbol(it.sidc, it.label, 30)
      const s = (it.size / 30) * k
      return <image href={r.url} x={it.x - r.ax * s} y={it.y - r.ay * s} width={r.w * s} height={r.h * s} style={sel} />
    }
    case 'label':
      return <g style={sel}><Halo x={it.x} y={it.y} text={it.text} size={it.size * k} color={it.color} /></g>
    case 'line': {
      const d = it.points.map((p, i) => `${i ? 'L' : 'M'}${p[0]} ${p[1]}`).join(' ')
      const w = (it.style === 'axis' ? 7 : it.style === 'phase' ? 3.5 : 2.5) * k
      const dash = it.style === 'phase' ? `${12 * k} ${6 * k}` : it.style === 'boundary' ? `${14 * k} ${5 * k} ${3 * k} ${5 * k}` : undefined
      const last = it.points[it.points.length - 1]
      const prev = it.points[it.points.length - 2]
      const head = (it.style === 'route' || it.style === 'axis') && prev && last
      const ang = head ? Math.atan2(last[1] - prev[1], last[0] - prev[0]) : 0
      const hl = (it.style === 'axis' ? 18 : 12) * k
      const text = (LINE_PREFIX[it.style] ?? '') + it.label
      return (
        <g style={sel}>
          <path d={d} fill="none" stroke="rgba(255,255,255,0.8)" strokeWidth={w + 2.5 * k} strokeLinejoin="round" strokeLinecap="round" />
          <path d={d} fill="none" stroke={it.color} strokeWidth={w} strokeDasharray={dash} strokeLinejoin="round" strokeLinecap="round" opacity={it.style === 'axis' ? 0.85 : 1} />
          {head && (
            <path
              d={`M${last[0] + Math.cos(ang + 2.6) * hl} ${last[1] + Math.sin(ang + 2.6) * hl} L${last[0]} ${last[1]} L${last[0] + Math.cos(ang - 2.6) * hl} ${last[1] + Math.sin(ang - 2.6) * hl}`}
              fill="none"
              stroke={it.color}
              strokeWidth={w}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}
          {it.label && it.points.length > 0 && (
            <>
              <Halo x={it.points[0][0]} y={it.points[0][1] - 12 * k} text={text} size={13 * k} color={it.color} />
              {it.style === 'phase' && last && <Halo x={last[0]} y={last[1] - 12 * k} text={text} size={13 * k} color={it.color} />}
            </>
          )}
        </g>
      )
    }
    case 'area': {
      const d = it.points.map((p, i) => `${i ? 'L' : 'M'}${p[0]} ${p[1]}`).join(' ') + ' Z'
      const c = centroid(it.points)
      return (
        <g style={sel}>
          <path d={d} fill={it.color} fillOpacity={0.12} stroke={it.color} strokeWidth={2.5 * k} strokeDasharray={it.style === 'nai' ? `${8 * k} ${5 * k}` : undefined} strokeLinejoin="round" />
          {(it.label || it.style !== 'zone') && <Halo x={c[0]} y={c[1]} text={(AREA_PREFIX[it.style] ?? '') + it.label} size={15 * k} color={it.color} />}
        </g>
      )
    }
    case 'ring': {
      const r = it.radiusM / mpp
      return (
        <g style={sel}>
          <circle cx={it.x} cy={it.y} r={r} fill="none" stroke="rgba(255,255,255,0.7)" strokeWidth={4 * k} />
          <circle cx={it.x} cy={it.y} r={r} fill={it.color} fillOpacity={0.05} stroke={it.color} strokeWidth={2 * k} strokeDasharray={`${10 * k} ${6 * k}`} />
          <circle cx={it.x} cy={it.y} r={3 * k} fill={it.color} />
          <Halo x={it.x} y={it.y - r - 10 * k} text={`${it.label ? it.label + ' ' : ''}${it.radiusM >= 1000 ? (it.radiusM / 1000).toFixed(1) + ' km' : Math.round(it.radiusM) + ' m'}`} size={12 * k} color={it.color} />
        </g>
      )
    }
  }
})

export function GridLayer({ d, k, minorVisible }: { d: MapData; k: number; minorVisible: boolean }): JSX.Element | null {
  if (!d.showGrid || !d.calib.widthM || !d.calib.heightM) return null
  const W = d.natural.w
  const H = d.natural.h
  const lines: JSX.Element[] = []
  const labels: JSX.Element[] = []
  const step = minorVisible ? 100 : 1000
  for (let e = 0; e <= d.calib.widthM + 0.01; e += step) {
    const major = e % 1000 === 0
    const x = mToPx({ e, n: 0 }, W, H, d.calib).x
    lines.push(<line key={'e' + e} x1={x} x2={x} y1={0} y2={H} stroke={major ? 'rgba(20,24,28,0.55)' : 'rgba(20,24,28,0.18)'} strokeWidth={(major ? 1.2 : 0.6) * k} />)
    if (major && e < d.calib.widthM) {
      const kmTxt = String(Math.floor(e / 1000)).padStart(2, '0')
      labels.push(<text key={'le' + e} x={x + 3 * k} y={10 * k} fontSize={10 * k} fill="rgba(20,24,28,0.8)" fontFamily="'Barlow Semi Condensed', sans-serif" fontWeight={700}>{kmTxt}</text>)
    }
  }
  for (let n = 0; n <= d.calib.heightM + 0.01; n += step) {
    const major = n % 1000 === 0
    const y = mToPx({ e: 0, n }, W, H, d.calib).y
    lines.push(<line key={'n' + n} y1={y} y2={y} x1={0} x2={W} stroke={major ? 'rgba(20,24,28,0.55)' : 'rgba(20,24,28,0.18)'} strokeWidth={(major ? 1.2 : 0.6) * k} />)
    if (major && n < d.calib.heightM) {
      const kmTxt = String(Math.floor(n / 1000)).padStart(2, '0')
      labels.push(<text key={'ln' + n} x={3 * k} y={y + (d.calib.origin === 'bl' ? -4 : 10) * k} fontSize={10 * k} fill="rgba(20,24,28,0.8)" fontFamily="'Barlow Semi Condensed', sans-serif" fontWeight={700}>{kmTxt}</text>)
    }
  }
  return (
    <g pointerEvents="none">
      {lines}
      {labels}
    </g>
  )
}

/** The map image, grid and every visible item, in map-pixel coordinates. k = map pixels per screen pixel. */
export function MapContent({ d, k, selectedId, minorGrid, draft }: { d: MapData; k: number; selectedId?: string | null; minorGrid?: boolean; draft?: MapItem | null }): JSX.Element {
  const visible = new Set(d.layers.filter((l) => l.visible).map((l) => l.id))
  const mpp = metresPerPx(d) || 1
  return (
    <>
      {d.asset ? (
        <image href={window.pb.asset.url(d.asset.id, d.asset.ext)} x={0} y={0} width={d.natural.w} height={d.natural.h} preserveAspectRatio="none" />
      ) : (
        <rect x={0} y={0} width={d.natural.w} height={d.natural.h} fill="#e9e4d4" />
      )}
      <GridLayer d={d} k={k} minorVisible={!!minorGrid} />
      {d.items.filter((it) => visible.has(it.layer)).map((it) => (
        <ItemView key={it.id} it={it} k={k} mpp={mpp} selected={it.id === selectedId} />
      ))}
      {draft && <ItemView it={draft} k={k} mpp={mpp} selected={false} />}
    </>
  )
}

export type { Pt }
