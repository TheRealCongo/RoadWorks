import { useEffect, useMemo, useRef, useState } from 'react'
import { Map as MapIcon, MousePointer2, Flag, Type, Route, Hexagon, CircleDot, Ruler, Eye, EyeOff, Lock, Unlock, Plus, Trash2, ImagePlus, ChevronUp, ChevronDown } from 'lucide-react'
import { newId } from '@shared/ids'
import { pxToM, gridRef, distance, bearingDeg, formatDistance, formatBearing, pathLength, polygonArea, formatArea, type GridPoint } from '@shared/map/geo'
import { registerNode } from '../registry'
import type { NodeViewProps } from '../types'
import { LiveInput } from '../../ui/LiveInput'
import { confirmDialog, promptText } from '../../ui/dialogs'
import { MapContent } from './MapRender'
import { AFFILIATIONS, ECHELONS, UNIT_TYPES, buildSidc, parseSidc, renderSymbol, type SymbolSpec } from './symbols'
import { COLORS, DEFAULT_COLOR, PRESETS, hitItem, metresPerPx, moveItem, type MapData, type MapItem, type Pt, type LineItem, type AreaItem } from './model'
import './style.css'

const BLANK = { w: 3200, h: 3200 }

function createMapData(): MapData {
  return {
    title: 'Map',
    asset: null,
    natural: BLANK,
    calib: { widthM: 12800, heightM: 12800, origin: 'bl' },
    preset: 'everon',
    gridDigits: 6,
    showGrid: true,
    layers: [
      { id: 'friendly', name: 'Friendly', visible: true, locked: false },
      { id: 'enemy', name: 'Enemy', visible: true, locked: false },
      { id: 'control', name: 'Control measures', visible: true, locked: false }
    ],
    items: []
  }
}

function MapPreview({ node }: NodeViewProps<MapData>): JSX.Element {
  const d = node.data
  const k = d.natural.w / Math.max(80, node.w)
  return (
    <div className="pb-map">
      <svg viewBox={`0 0 ${d.natural.w} ${d.natural.h}`} preserveAspectRatio="xMidYMid meet" className="pb-map-svg">
        <MapContent d={d} k={k} />
      </svg>
      <div className="pb-map-title">{d.title || 'Map'}</div>
    </div>
  )
}

type Tool = 'select' | 'symbol' | 'label' | 'line' | 'area' | 'ring' | 'measure'

export function SymbolPicker({ spec, onChange }: { spec: SymbolSpec; onChange(s: SymbolSpec): void }): JSX.Element {
  return (
    <div className="pb-map-symbols">
      <div className="pb-seg">
        {AFFILIATIONS.map((a) => (
          <button key={a.id} className={spec.affiliation === a.id ? 'on' : ''} onClick={() => onChange({ ...spec, affiliation: a.id })}>
            {a.label}
          </button>
        ))}
      </div>
      <div className="pb-map-symgrid">
        {UNIT_TYPES.map((u) => {
          const r = renderSymbol(buildSidc({ ...spec, unit: u.id, echelon: '-', hq: false }), '', 18)
          return (
            <button key={u.id} title={u.label} className={spec.unit === u.id ? 'on' : ''} onClick={() => onChange({ ...spec, unit: u.id })}>
              <img src={r.url} alt="" />
              <span>{u.label}</span>
            </button>
          )
        })}
      </div>
      <label className="pb-field">
        <span>Echelon</span>
        <select value={spec.echelon} onChange={(e) => onChange({ ...spec, echelon: e.target.value as SymbolSpec['echelon'] })}>
          {ECHELONS.map((e) => (
            <option key={e.id} value={e.id}>{e.label}</option>
          ))}
        </select>
      </label>
      <label className="pb-check-inline">
        <input type="checkbox" checked={spec.hq} onChange={(e) => onChange({ ...spec, hq: e.target.checked })} /> Headquarters
      </label>
    </div>
  )
}

function ColorPick({ value, onChange }: { value: string; onChange(c: string): void }): JSX.Element {
  return (
    <div className="pb-map-colors">
      {COLORS.map((c) => (
        <button key={c} className={`pb-swatch ${c === value ? 'on' : ''}`} style={{ background: c }} onClick={() => onChange(c)} />
      ))}
    </div>
  )
}

function MapEditor({ node, update }: NodeViewProps<MapData>): JSX.Element {
  const d = node.data
  const stageRef = useRef<HTMLDivElement>(null)
  const [view, setView] = useState({ x: 0, y: 0, z: 0.25 })
  const [size, setSize] = useState({ w: 900, h: 700 })
  const [tool, setTool] = useState<Tool>('select')
  const [sel, setSel] = useState<string | null>(null)
  const [layer, setLayer] = useState(d.layers[0]?.id ?? 'friendly')
  const [spec, setSpec] = useState<SymbolSpec>({ affiliation: 'F', unit: 'inf', echelon: 'D', hq: false })
  const [lineStyle, setLineStyle] = useState<LineItem['style']>('route')
  const [areaStyle, setAreaStyle] = useState<AreaItem['style']>('objective')
  const [draft, setDraft] = useState<MapItem | null>(null)
  const [measure, setMeasure] = useState<Pt[]>([])
  const [cursor, setCursor] = useState<Pt | null>(null)
  const [tab, setTab] = useState<'item' | 'layers' | 'map'>('map')
  const drag = useRef<{ kind: 'pan' | 'move' | 'ring'; sx: number; sy: number; vx: number; vy: number; id?: string; last?: Pt; key: string } | null>(null)
  const fitted = useRef(false)

  useEffect(() => {
    const el = stageRef.current
    if (!el) return
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  useEffect(() => {
    if (fitted.current || size.w < 50) return
    fitted.current = true
    const z = Math.min(size.w / d.natural.w, size.h / d.natural.h) * 0.95
    setView({ z, x: (size.w - d.natural.w * z) / 2, y: (size.h - d.natural.h * z) / 2 })
  }, [size, d.natural])
  useEffect(() => {
    if (sel) setTab('item')
  }, [sel])

  const k = 1 / view.z
  const mpp = metresPerPx(d) || 1
  const toMap = (e: { clientX: number; clientY: number }): Pt => {
    const r = stageRef.current!.getBoundingClientRect()
    return [(e.clientX - r.left - view.x) / view.z, (e.clientY - r.top - view.y) / view.z]
  }
  const gp = (p: Pt): GridPoint => pxToM({ x: p[0], y: p[1] }, d.natural.w, d.natural.h, d.calib)
  const visible = useMemo(() => new Set(d.layers.filter((l) => l.visible).map((l) => l.id)), [d.layers])
  const locked = useMemo(() => new Set(d.layers.filter((l) => l.locked).map((l) => l.id)), [d.layers])
  const selected = d.items.find((i) => i.id === sel) ?? null
  const patchSel = (fn: (it: MapItem) => void, key?: string): void =>
    update((x) => {
      const it = x.items.find((i) => i.id === sel)
      if (it) fn(it)
    }, key)

  const finishDraft = (): void => {
    if (!draft) return
    if ((draft.kind === 'line' && draft.points.length >= 2) || (draft.kind === 'area' && draft.points.length >= 3)) {
      const it = draft
      update((x) => { x.items.push(it) })
      setSel(it.id)
    }
    setDraft(null)
  }

  const onDown = (e: React.PointerEvent): void => {
    const p = toMap(e)
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    if (e.button === 1 || e.button === 2 || (e.button === 0 && e.altKey)) {
      drag.current = { kind: 'pan', sx: e.clientX, sy: e.clientY, vx: view.x, vy: view.y, key: '' }
      return
    }
    if (e.button !== 0) return
    if (tool === 'select') {
      const hit = hitItem(d.items, visible, p[0], p[1], 8 * k, (it) => it.radiusM / mpp)
      setSel(hit?.id ?? null)
      if (hit && !locked.has(hit.layer)) drag.current = { kind: 'move', sx: e.clientX, sy: e.clientY, vx: 0, vy: 0, id: hit.id, last: p, key: 'move:' + newId() }
      else drag.current = { kind: 'pan', sx: e.clientX, sy: e.clientY, vx: view.x, vy: view.y, key: '' }
      return
    }
    if (locked.has(layer)) return
    if (tool === 'symbol') {
      const it: MapItem = { id: newId(), layer, kind: 'symbol', x: p[0], y: p[1], sidc: buildSidc(spec), label: '', size: 30 }
      update((x) => { x.items.push(it) })
      setSel(it.id)
    } else if (tool === 'label') {
      void promptText('Map label', { placeholder: 'e.g. LZ FALCON', okLabel: 'Place' }).then((t) => {
        if (!t?.trim()) return
        const it: MapItem = { id: newId(), layer, kind: 'label', x: p[0], y: p[1], text: t.trim(), color: '#111111', size: 16 }
        update((x) => { x.items.push(it) })
        setSel(it.id)
      })
    } else if (tool === 'line') {
      if (draft?.kind === 'line') setDraft({ ...draft, points: [...draft.points, p] })
      else setDraft({ id: newId(), layer, kind: 'line', style: lineStyle, points: [p], label: '', color: DEFAULT_COLOR[lineStyle] })
      if (e.detail === 2) finishDraft()
    } else if (tool === 'area') {
      if (draft?.kind === 'area') setDraft({ ...draft, points: [...draft.points, p] })
      else setDraft({ id: newId(), layer, kind: 'area', style: areaStyle, points: [p], label: '', color: DEFAULT_COLOR[areaStyle] })
      if (e.detail === 2) finishDraft()
    } else if (tool === 'ring') {
      const it: MapItem = { id: newId(), layer, kind: 'ring', x: p[0], y: p[1], radiusM: 0, label: '', color: '#d8312a' }
      setDraft(it)
      drag.current = { kind: 'ring', sx: e.clientX, sy: e.clientY, vx: 0, vy: 0, key: '' }
    } else if (tool === 'measure') {
      setMeasure((m) => (e.detail === 2 ? [] : [...m, p]))
    }
  }
  const onMove = (e: React.PointerEvent): void => {
    const p = toMap(e)
    setCursor(p)
    const g = drag.current
    if (!g) return
    if (g.kind === 'pan') setView((v) => ({ ...v, x: g.vx + e.clientX - g.sx, y: g.vy + e.clientY - g.sy }))
    else if (g.kind === 'move' && g.id && g.last) {
      const dx = p[0] - g.last[0]
      const dy = p[1] - g.last[1]
      g.last = p
      update((x) => {
        const it = x.items.find((i) => i.id === g.id)
        if (it) moveItem(it, dx, dy)
      }, g.key)
    } else if (g.kind === 'ring' && draft?.kind === 'ring') {
      setDraft({ ...draft, radiusM: Math.round(Math.hypot(p[0] - draft.x, p[1] - draft.y) * mpp) })
    }
  }
  const onUp = (): void => {
    const g = drag.current
    drag.current = null
    if (g?.kind === 'ring' && draft?.kind === 'ring') {
      if (draft.radiusM > 5) {
        const it = draft
        update((x) => { x.items.push(it) })
        setSel(it.id)
      }
      setDraft(null)
    }
  }
  const onWheel = (e: React.WheelEvent): void => {
    const r = stageRef.current!.getBoundingClientRect()
    const mx = e.clientX - r.left
    const my = e.clientY - r.top
    const z = Math.min(8, Math.max(0.02, view.z * (e.deltaY < 0 ? 1.15 : 1 / 1.15)))
    setView({ z, x: mx - ((mx - view.x) / view.z) * z, y: my - ((my - view.y) / view.z) * z })
  }

  const preview: MapItem | null = draft && cursor && (draft.kind === 'line' || draft.kind === 'area') ? { ...draft, points: [...draft.points, cursor] } : draft
  const measurePts = cursor && measure.length ? [...measure, cursor] : measure
  const measureM = measurePts.map(gp)
  const lastSeg = measureM.length >= 2 ? [measureM[measureM.length - 2], measureM[measureM.length - 1]] : null
  const fileName = d.asset?.name

  return (
    <div
      className="pb-mapedit"
      tabIndex={0}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) return
        if (e.key === 'Enter') finishDraft()
        if (e.key === 'Escape') {
          if (draft) setDraft(null)
          else if (measure.length) setMeasure([])
          else setSel(null)
          e.preventDefault()
        }
        if ((e.key === 'Delete' || e.key === 'Backspace') && sel) {
          update((x) => { x.items = x.items.filter((i) => i.id !== sel) })
          setSel(null)
        }
        const keys: Record<string, Tool> = { v: 'select', s: 'symbol', t: 'label', l: 'line', a: 'area', r: 'ring', m: 'measure' }
        const t = keys[e.key.toLowerCase()]
        if (t && !e.ctrlKey) {
          finishDraft()
          setTool(t)
        }
      }}
    >
      <div className="pb-mapedit-tools">
        {(
          [
            ['select', MousePointer2, 'Select and move (V)'],
            ['symbol', Flag, 'Unit symbol (S)'],
            ['label', Type, 'Label (T)'],
            ['line', Route, 'Route or phase line (L): click points, double-click to finish'],
            ['area', Hexagon, 'Area (A): click corners, double-click to finish'],
            ['ring', CircleDot, 'Range ring (R): drag out the radius'],
            ['measure', Ruler, 'Measure (M): click points, double-click to clear']
          ] as const
        ).map(([t, I, title]) => (
          <button key={t} className={`pb-rail-btn ${tool === t ? 'on' : ''}`} title={title} aria-label={title} onClick={() => { finishDraft(); setTool(t) }}>
            <I size={17} />
          </button>
        ))}
      </div>
      <div
        ref={stageRef}
        className={`pb-mapedit-stage tool-${tool}`}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerLeave={() => setCursor(null)}
        onWheel={onWheel}
        onContextMenu={(e) => e.preventDefault()}
      >
        <svg width={size.w} height={size.h}>
          <g transform={`translate(${view.x} ${view.y}) scale(${view.z})`}>
            <MapContent d={d} k={k} selectedId={sel} minorGrid={view.z * (100 / mpp) > 18} draft={preview} />
            {measurePts.length > 0 && (
              <g pointerEvents="none">
                <path d={measurePts.map((p, i) => `${i ? 'L' : 'M'}${p[0]} ${p[1]}`).join(' ')} fill="none" stroke="#f2c14e" strokeWidth={3 * k} strokeDasharray={`${8 * k} ${4 * k}`} />
                {measurePts.map((p, i) => (
                  <circle key={i} cx={p[0]} cy={p[1]} r={4 * k} fill="#f2c14e" stroke="#111" strokeWidth={k} />
                ))}
              </g>
            )}
          </g>
        </svg>
        <div className="pb-mapedit-readout">
          {cursor && d.calib.widthM > 0 && (
            <span>
              Grid <b>{gridRef(gp(cursor).e, gp(cursor).n, d.gridDigits)}</b>
            </span>
          )}
          {measureM.length >= 2 && (
            <span>
              Total <b>{formatDistance(pathLength(measureM))}</b>
              {lastSeg && (
                <>
                  , last leg {formatDistance(distance(lastSeg[0], lastSeg[1]))} at <b>{formatBearing(bearingDeg(lastSeg[0], lastSeg[1]))}</b>
                </>
              )}
            </span>
          )}
          {draft && (draft.kind === 'line' || draft.kind === 'area') && <span>Click to add points. Double-click or Enter to finish, Esc to cancel.</span>}
        </div>
      </div>
      <aside className="pb-mapedit-side">
        <div className="pb-tabs">
          <button className={tab === 'item' ? 'on' : ''} onClick={() => setTab('item')}>{tool === 'symbol' && !selected ? 'Symbol' : 'Item'}</button>
          <button className={tab === 'layers' ? 'on' : ''} onClick={() => setTab('layers')}>Layers</button>
          <button className={tab === 'map' ? 'on' : ''} onClick={() => setTab('map')}>Map</button>
        </div>
        {tab === 'item' && (
          <div className="pb-mapedit-panel">
            {!selected && tool === 'symbol' && (
              <>
                <p className="pb-modal-hint">Pick a symbol, then click the map to place it.</p>
                <SymbolPicker spec={spec} onChange={setSpec} />
              </>
            )}
            {!selected && tool === 'line' && (
              <label className="pb-field"><span>Line type</span>
                <select value={lineStyle} onChange={(e) => setLineStyle(e.target.value as LineItem['style'])}>
                  <option value="route">Route</option><option value="phase">Phase line</option><option value="boundary">Boundary</option><option value="axis">Axis of advance</option>
                </select>
              </label>
            )}
            {!selected && tool === 'area' && (
              <label className="pb-field"><span>Area type</span>
                <select value={areaStyle} onChange={(e) => setAreaStyle(e.target.value as AreaItem['style'])}>
                  <option value="objective">Objective</option><option value="ao">Area of operations</option><option value="nai">Named area of interest</option><option value="zone">Zone</option>
                </select>
              </label>
            )}
            {!selected && !['symbol', 'line', 'area'].includes(tool) && <p className="pb-modal-hint">Select something on the map to edit it.</p>}
            {selected && (
              <>
                {selected.kind === 'symbol' && (
                  <>
                    <label className="pb-field-label">Designation</label>
                    <LiveInput value={selected.label} placeholder="e.g. 1-2" onValue={(v) => patchSel((it) => { if (it.kind === 'symbol') it.label = v }, 'lbl:' + selected.id)} />
                    <SymbolPicker spec={parseSidc(selected.sidc)} onChange={(s) => patchSel((it) => { if (it.kind === 'symbol') it.sidc = buildSidc(s) })} />
                    <label className="pb-field"><span>Size</span>
                      <input type="range" min={16} max={64} value={selected.size} onChange={(e) => { const v = Number(e.target.value); patchSel((it) => { if (it.kind === 'symbol') it.size = v }, 'size:' + selected.id) }} />
                    </label>
                  </>
                )}
                {selected.kind === 'label' && (
                  <>
                    <label className="pb-field-label">Text</label>
                    <LiveInput value={selected.text} onValue={(v) => patchSel((it) => { if (it.kind === 'label') it.text = v }, 'txt:' + selected.id)} />
                    <label className="pb-field"><span>Size</span>
                      <input type="range" min={10} max={48} value={selected.size} onChange={(e) => { const v = Number(e.target.value); patchSel((it) => { if (it.kind === 'label') it.size = v }, 'size:' + selected.id) }} />
                    </label>
                    <ColorPick value={selected.color} onChange={(c) => patchSel((it) => { if (it.kind === 'label') it.color = c })} />
                  </>
                )}
                {(selected.kind === 'line' || selected.kind === 'area' || selected.kind === 'ring') && (
                  <>
                    <label className="pb-field-label">Name</label>
                    <LiveInput value={selected.label} placeholder={selected.kind === 'line' ? 'e.g. BRAVO' : selected.kind === 'area' ? 'e.g. IRON' : 'e.g. Mortar range'} onValue={(v) => patchSel((it) => { if (it.kind !== 'symbol' && it.kind !== 'label') it.label = v }, 'lbl:' + selected.id)} />
                    {selected.kind === 'line' && (
                      <label className="pb-field"><span>Type</span>
                        <select value={selected.style} onChange={(e) => { const v = e.target.value as LineItem['style']; patchSel((it) => { if (it.kind === 'line') it.style = v }) }}>
                          <option value="route">Route</option><option value="phase">Phase line</option><option value="boundary">Boundary</option><option value="axis">Axis of advance</option>
                        </select>
                      </label>
                    )}
                    {selected.kind === 'area' && (
                      <label className="pb-field"><span>Type</span>
                        <select value={selected.style} onChange={(e) => { const v = e.target.value as AreaItem['style']; patchSel((it) => { if (it.kind === 'area') it.style = v }) }}>
                          <option value="objective">Objective</option><option value="ao">Area of operations</option><option value="nai">Named area of interest</option><option value="zone">Zone</option>
                        </select>
                      </label>
                    )}
                    {selected.kind === 'ring' && (
                      <label className="pb-field"><span>Radius (m)</span>
                        <input type="number" min={1} value={selected.radiusM} onChange={(e) => { const v = Math.max(1, Number(e.target.value)); patchSel((it) => { if (it.kind === 'ring') it.radiusM = v }, 'r:' + selected.id) }} />
                      </label>
                    )}
                    <ColorPick value={selected.color} onChange={(c) => patchSel((it) => { if (it.kind !== 'symbol' && it.kind !== 'label') it.color = c })} />
                    <div className="pb-mapedit-stat">
                      {selected.kind === 'line' && <>Length {formatDistance(pathLength(selected.points.map(gp)))}</>}
                      {selected.kind === 'area' && <>Area {formatArea(polygonArea(selected.points.map(gp)))}</>}
                    </div>
                  </>
                )}
                <label className="pb-field"><span>Layer</span>
                  <select value={selected.layer} onChange={(e) => { const v = e.target.value; patchSel((it) => { it.layer = v }) }}>
                    {d.layers.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
                  </select>
                </label>
                {(selected.kind === 'symbol' || selected.kind === 'label' || selected.kind === 'ring') && d.calib.widthM > 0 && (
                  <div className="pb-mapedit-stat">At grid {gridRef(gp([selected.x, selected.y]).e, gp([selected.x, selected.y]).n, d.gridDigits)}</div>
                )}
                <button className="pb-btn small danger" onClick={() => { update((x) => { x.items = x.items.filter((i) => i.id !== selected.id) }); setSel(null) }}>
                  <Trash2 size={13} /> Delete
                </button>
              </>
            )}
            <div className="pb-mapedit-newlayer">
              New items go on
              <select value={layer} onChange={(e) => setLayer(e.target.value)}>
                {d.layers.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
              </select>
            </div>
          </div>
        )}
        {tab === 'layers' && (
          <div className="pb-mapedit-panel">
            {d.layers.map((l, i) => (
              <div key={l.id} className={`pb-mapedit-layer ${layer === l.id ? 'on' : ''}`} onClick={() => setLayer(l.id)}>
                <button className="pb-icon-btn" title={l.visible ? 'Hide' : 'Show'} onClick={(e) => { e.stopPropagation(); update((x) => { const y = x.layers.find((z) => z.id === l.id); if (y) y.visible = !y.visible }) }}>
                  {l.visible ? <Eye size={14} /> : <EyeOff size={14} />}
                </button>
                <button className="pb-icon-btn" title={l.locked ? 'Unlock' : 'Lock'} onClick={(e) => { e.stopPropagation(); update((x) => { const y = x.layers.find((z) => z.id === l.id); if (y) y.locked = !y.locked }) }}>
                  {l.locked ? <Lock size={14} /> : <Unlock size={14} />}
                </button>
                <LiveInput value={l.name} onValue={(v) => update((x) => { const y = x.layers.find((z) => z.id === l.id); if (y) y.name = v }, 'ln:' + l.id)} />
                <span className="count">{d.items.filter((it) => it.layer === l.id).length}</span>
                <button className="pb-icon-btn" title="Move up" disabled={i === 0} onClick={(e) => { e.stopPropagation(); update((x) => { const [y] = x.layers.splice(i, 1); x.layers.splice(i - 1, 0, y) }) }}><ChevronUp size={13} /></button>
                <button className="pb-icon-btn" title="Move down" disabled={i === d.layers.length - 1} onClick={(e) => { e.stopPropagation(); update((x) => { const [y] = x.layers.splice(i, 1); x.layers.splice(i + 1, 0, y) }) }}><ChevronDown size={13} /></button>
                <button
                  className="pb-icon-btn"
                  title="Delete layer"
                  disabled={d.layers.length <= 1}
                  onClick={async (e) => {
                    e.stopPropagation()
                    const n = d.items.filter((it) => it.layer === l.id).length
                    if (n && !(await confirmDialog(`Delete “${l.name}” and its ${n} item${n === 1 ? '' : 's'}?`, { okLabel: 'Delete', danger: true }))) return
                    update((x) => {
                      x.layers = x.layers.filter((y) => y.id !== l.id)
                      x.items = x.items.filter((it) => it.layer !== l.id)
                    })
                    if (layer === l.id) setLayer(d.layers.find((y) => y.id !== l.id)?.id ?? '')
                  }}
                >
                  <Trash2 size={13} />
                </button>
              </div>
            ))}
            <button className="pb-btn small" onClick={() => { const id = newId(); update((x) => { x.layers.push({ id, name: 'New layer', visible: true, locked: false }) }); setLayer(id) }}>
              <Plus size={13} /> Add layer
            </button>
            <p className="pb-modal-hint">Draw order follows the item order; layers group items so you can hide the enemy picture or lock the base plan.</p>
          </div>
        )}
        {tab === 'map' && (
          <div className="pb-mapedit-panel">
            <label className="pb-field-label">Title</label>
            <LiveInput value={d.title} onValue={(v) => update((x) => { x.title = v }, 'title')} />
            <label className="pb-field-label">Map image</label>
            <div className="pb-mapedit-file">{fileName ?? 'Blank sheet (add a screenshot of the in-game map)'}</div>
            <button
              className="pb-btn small"
              onClick={async () => {
                const [p] = await window.pb.app.pickFiles([{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp'] }], false)
                if (!p) return
                const [a] = await window.pb.asset.importPaths([p])
                if (!a) return
                const img = new Image()
                img.onload = () => {
                  const nat = { w: img.naturalWidth, h: img.naturalHeight }
                  const sx = nat.w / d.natural.w
                  const sy = nat.h / d.natural.h
                  update((x) => {
                    x.asset = a
                    x.natural = nat
                    for (const it of x.items) {
                      if (it.kind === 'line' || it.kind === 'area') it.points = it.points.map(([px, py]) => [px * sx, py * sy] as Pt)
                      else {
                        it.x *= sx
                        it.y *= sy
                      }
                    }
                  })
                  fitted.current = false
                }
                img.src = window.pb.asset.url(a.id, a.ext)
              }}
            >
              <ImagePlus size={13} /> {d.asset ? 'Replace image' : 'Choose map image'}
            </button>
            <label className="pb-field"><span>Terrain</span>
              <select
                value={d.preset}
                onChange={(e) => {
                  const p = PRESETS.find((x) => x.id === e.target.value)!
                  update((x) => {
                    x.preset = p.id
                    if (p.widthM) x.calib = { ...x.calib, widthM: p.widthM, heightM: p.heightM }
                  })
                }}
              >
                {PRESETS.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </label>
            <label className="pb-field"><span>Image width (m)</span>
              <input type="number" min={1} value={d.calib.widthM} onChange={(e) => { const v = Math.max(1, Number(e.target.value)); update((x) => { x.calib.widthM = v; x.preset = 'custom' }, 'calw') }} />
            </label>
            <label className="pb-field"><span>Image height (m)</span>
              <input type="number" min={1} value={d.calib.heightM} onChange={(e) => { const v = Math.max(1, Number(e.target.value)); update((x) => { x.calib.heightM = v; x.preset = 'custom' }, 'calh') }} />
            </label>
            <label className="pb-field"><span>Grid origin</span>
              <select value={d.calib.origin} onChange={(e) => { const v = e.target.value as 'bl' | 'tl'; update((x) => { x.calib.origin = v }) }}>
                <option value="bl">Bottom-left (Reforger)</option>
                <option value="tl">Top-left</option>
              </select>
            </label>
            <label className="pb-field"><span>Grid reference</span>
              <select value={d.gridDigits} onChange={(e) => { const v = Number(e.target.value) as 6 | 8 | 10; update((x) => { x.gridDigits = v }) }}>
                <option value={6}>6 figures (100 m)</option>
                <option value={8}>8 figures (10 m)</option>
                <option value={10}>10 figures (1 m)</option>
              </select>
            </label>
            <label className="pb-check-inline"><input type="checkbox" checked={d.showGrid} onChange={(e) => { const v = e.target.checked; update((x) => { x.showGrid = v }) }} /> Show grid</label>
            <p className="pb-modal-hint">For an accurate grid, use an image that covers the whole terrain edge to edge, such as a full in-game map export.</p>
          </div>
        )}
      </aside>
    </div>
  )
}

registerNode<MapData>({
  type: 'map',
  label: 'Map',
  icon: MapIcon,
  category: 'gamedev',
  description: 'An op or mission map with grid references, NATO symbols, routes, objectives, range rings and measuring.',
  defaultSize: { w: 560, h: 560 },
  minSize: { w: 200, h: 200 },
  dataVersion: 1,
  editable: false,
  heavy: true,
  keepAspect: false,
  createData: createMapData,
  Component: MapPreview,
  FocusEditor: MapEditor,
  toText: (d) => [d.title, ...d.items.map((it) => (it.kind === 'label' ? it.text : it.kind === 'symbol' ? it.label : it.label)).filter(Boolean)].join('\n'),
  assetRefs: (d) => (d.asset ? [d.asset.id] : []),
  migrate: (d) => ({ ...createMapData(), ...d })
})
