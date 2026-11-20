import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Box, Brush, Download, Eraser, MousePointer2, PaintBucket, Pipette, Redo2, Square, Undo2 } from 'lucide-react'
import { newId } from '@shared/ids'
import { floodFill, rectFill, resizeLevel, type LevelObject } from '@shared/level/tiled'
import { useWorkspace } from '../../store/workspace'
import { LiveInput } from '../../ui/LiveInput'
import { confirmDialog } from '../../ui/dialogs'
import type { NodeViewProps } from '../types'
import { activeObjectLayer, activeTileLayer, cellsOnLine, objectAt, screenToCell, type ViewTransform } from './levelMath'
import { OBJECT_COLORS, renderLevel } from './render'
import { exportLevelJson, exportLevelPng, exportLevelTmj, renderThumbDataUrl } from './exporters'
import { Palette } from './Palette'
import { LayersPanel } from './LayersPanel'
import { ObjectProps } from './ObjectProps'
import { useLevelImages } from './useImages'
import type { LevelNodeData } from './types'

type Tool = 'brush' | 'rect' | 'fill' | 'eraser' | 'picker' | 'object' | 'select'

const TOOLS: { id: Tool; key: string; icon: typeof Brush; title: string }[] = [
  { id: 'brush', key: 'b', icon: Brush, title: 'Brush (B)' },
  { id: 'rect', key: 'r', icon: Square, title: 'Rectangle (R)' },
  { id: 'fill', key: 'f', icon: PaintBucket, title: 'Fill (F)' },
  { id: 'eraser', key: 'e', icon: Eraser, title: 'Eraser (E)' },
  { id: 'picker', key: 'i', icon: Pipette, title: 'Picker (I)' },
  { id: 'object', key: 'o', icon: Box, title: 'Object (O)' },
  { id: 'select', key: 'v', icon: MousePointer2, title: 'Select / move (V)' }
]

const OBJECT_KINDS: LevelObject['kind'][] = ['spawn', 'item', 'enemy', 'trigger', 'note']

type DragSession =
  | { kind: 'pan'; startX: number; startY: number; viewX: number; viewY: number }
  | { kind: 'paint'; strokeId: string; gid: number; layerId: string; lastX: number; lastY: number }
  | { kind: 'rect'; gid: number; layerId: string; x0: number; y0: number; x1: number; y1: number }
  | { kind: 'object'; layerId: string; objectId: string; grabX: number; grabY: number }

export function LevelEditor({ node, update, updateQuiet }: NodeViewProps<LevelNodeData>): JSX.Element {
  const d = node.data
  const level = d.level

  const [tool, setTool] = useState<Tool>('brush')
  const [selectedGid, setSelectedGid] = useState(1)
  const [selectedKind, setSelectedKind] = useState<LevelObject['kind']>('spawn')
  const [selectedLayerId, setSelectedLayerId] = useState(level.layers[0]?.id ?? '')
  const [selectedObjectId, setSelectedObjectId] = useState<string | null>(null)
  const [view, setViewState] = useState<ViewTransform>({ x: 8, y: 8, zoom: 1 })
  const [hover, setHover] = useState<{ x: number; y: number } | null>(null)
  const [rect, setRect] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null)
  const [panning, setPanning] = useState(false)
  const [exportOpen, setExportOpen] = useState(false)
  const [mapW, setMapW] = useState(String(level.width))
  const [mapH, setMapH] = useState(String(level.height))

  const canvasRef = useRef<HTMLCanvasElement>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const viewRef = useRef(view)
  const dragRef = useRef<DragSession | null>(null)
  const spaceRef = useRef(false)
  const levelRef = useRef(level)
  const imagesRef = useRef<Record<string, HTMLImageElement>>({})
  const updateRef = useRef(update)
  const didInit = useRef(false)

  const images = useLevelImages(d.images)

  levelRef.current = level
  imagesRef.current = images
  updateRef.current = update
  const quietRef = useRef(updateQuiet)
  quietRef.current = updateQuiet

  const setView = useCallback((v: ViewTransform): void => {
    viewRef.current = v
    setViewState(v)
  }, [])

  const selectedObject = useMemo(() => {
    if (!selectedObjectId) return null
    for (const layer of level.layers) {
      if (layer.kind !== 'objects') continue
      const o = (layer.objects ?? []).find((x) => x.id === selectedObjectId)
      if (o) return o
    }
    return null
  }, [level, selectedObjectId])

  useEffect(() => {
    if (!level.layers.some((l) => l.id === selectedLayerId)) setSelectedLayerId(level.layers[0]?.id ?? '')
  }, [level, selectedLayerId])

  useEffect(() => {
    if (selectedObjectId && !selectedObject) setSelectedObjectId(null)
  }, [selectedObjectId, selectedObject])

  useEffect(() => {
    setMapW(String(level.width))
    setMapH(String(level.height))
  }, [level.width, level.height])

  useEffect(() => {
    rootRef.current?.focus()
  }, [])

  useEffect(() => {
    if (didInit.current) return
    didInit.current = true
    // Fit the whole map once the canvas has a size (it may take a few frames to lay out).
    let tries = 0
    let timer: ReturnType<typeof setTimeout>
    const fit = (): void => {
      const el = canvasRef.current
      const l = levelRef.current
      const cw = el?.clientWidth || el?.parentElement?.clientWidth || 0
      const ch = el?.clientHeight || el?.parentElement?.clientHeight || 0
      if ((cw <= 0 || ch <= 0) && tries++ < 40) {
        timer = setTimeout(fit, 25)
        return
      }
      if (cw <= 0 || ch <= 0) return
      const zoom = Math.max(0.25, Math.min(2, 0.92 * Math.min(cw / (l.width * l.tileW), ch / (l.height * l.tileH))))
      setView({ x: (cw - l.width * l.tileW * zoom) / 2, y: (ch - l.height * l.tileH * zoom) / 2, zoom })
    }
    timer = setTimeout(fit, 30)
    return () => clearTimeout(timer)
  }, [setView])

  // Redraw the canvas whenever the level, view or overlays change.
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const dpr = window.devicePixelRatio || 1
    const cw = canvas.clientWidth
    const ch = canvas.clientHeight
    canvas.width = Math.max(1, Math.round(cw * dpr))
    canvas.height = Math.max(1, Math.round(ch * dpr))
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, cw, ch)
    renderLevel(ctx, level, view, { images, grid: true, hover, selectedObjectId, rectPreview: rect })
  }, [level, view, images, hover, selectedObjectId, rect])

  // Wheel zoom around the cursor (attached manually so preventDefault works).
  useEffect(() => {
    const el = canvasRef.current
    if (!el) return
    const onWheel = (e: WheelEvent): void => {
      e.preventDefault()
      const r = el.getBoundingClientRect()
      const mx = e.clientX - r.left
      const my = e.clientY - r.top
      const v = viewRef.current
      const zoom = Math.min(4, Math.max(0.25, v.zoom * Math.exp(-e.deltaY * 0.0015)))
      const wx = (mx - v.x) / v.zoom
      const wy = (my - v.y) / v.zoom
      setView({ x: mx - wx * zoom, y: my - wy * zoom, zoom })
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [setView])

  // Render the thumbnail once when the editor closes.
  useEffect(() => {
    return () => {
      const dataUrl = renderThumbDataUrl(levelRef.current, imagesRef.current)
      if (dataUrl) quietRef.current((n) => { n.data.thumb = dataUrl })
    }
  }, [])

  const toCell = (e: { clientX: number; clientY: number }): { x: number; y: number } => {
    const rect = canvasRef.current!.getBoundingClientRect()
    return screenToCell(viewRef.current, e.clientX - rect.left, e.clientY - rect.top, levelRef.current.tileW, levelRef.current.tileH)
  }
  const toFrac = (e: { clientX: number; clientY: number }): { x: number; y: number } => {
    const rect = canvasRef.current!.getBoundingClientRect()
    const v = viewRef.current
    const l = levelRef.current
    return { x: (e.clientX - rect.left - v.x) / (l.tileW * v.zoom), y: (e.clientY - rect.top - v.y) / (l.tileH * v.zoom) }
  }

  const paintCell = (layerId: string, gid: number, x: number, y: number, strokeId: string): void => {
    const l = levelRef.current
    if (x < 0 || y < 0 || x >= l.width || y >= l.height) return
    update((dd) => {
      const layer = dd.level.layers.find((z) => z.id === layerId)
      if (!layer || layer.kind !== 'tiles' || !layer.tiles) return
      layer.tiles[y * dd.level.width + x] = gid
    }, 'paint:' + strokeId)
  }

  const onKeyDown = (e: React.KeyboardEvent): void => {
    if ((e.target as HTMLElement).closest('input, textarea, select, [contenteditable=true]')) return
    const k = e.key.toLowerCase()
    if (k === ' ') {
      spaceRef.current = true
      e.preventDefault()
      e.stopPropagation()
      return
    }
    const t = TOOLS.find((x) => x.key === k)
    if (t) {
      e.preventDefault()
      e.stopPropagation()
      setTool(t.id)
    }
  }
  const onKeyUp = (e: React.KeyboardEvent): void => {
    if (e.key === ' ') spaceRef.current = false
  }

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>): void => {
    if (e.button !== 0 && e.button !== 1) return
    e.currentTarget.setPointerCapture(e.pointerId)

    if (e.button === 1 || (e.button === 0 && spaceRef.current)) {
      e.preventDefault()
      dragRef.current = { kind: 'pan', startX: e.clientX, startY: e.clientY, viewX: viewRef.current.x, viewY: viewRef.current.y }
      setPanning(true)
      return
    }

    const l = levelRef.current
    if (tool === 'select') {
      const layer = activeObjectLayer(l, selectedLayerId)
      const frac = toFrac(e)
      const obj = layer ? objectAt(layer, frac.x, frac.y) : null
      if (obj && layer) {
        setSelectedObjectId(obj.id)
        dragRef.current = { kind: 'object', layerId: layer.id, objectId: obj.id, grabX: frac.x - obj.x, grabY: frac.y - obj.y }
      } else {
        setSelectedObjectId(null)
      }
      return
    }

    if (tool === 'object') {
      const layer = activeObjectLayer(l, selectedLayerId)
      if (!layer || layer.locked || !layer.visible) return
      const frac = toFrac(e)
      const existing = objectAt(layer, frac.x, frac.y)
      if (existing) {
        setSelectedObjectId(existing.id)
        dragRef.current = { kind: 'object', layerId: layer.id, objectId: existing.id, grabX: frac.x - existing.x, grabY: frac.y - existing.y }
        return
      }
      const snap = (v: number): number => (e.shiftKey ? v : Math.round(v * 2) / 2)
      const x = snap(frac.x)
      const y = snap(frac.y)
      const id = newId()
      const size = selectedKind === 'trigger' ? 2 : 1
      update((dd) => {
        const ly = dd.level.layers.find((z) => z.id === layer.id)
        if (!ly || ly.kind !== 'objects') return
        ;(ly.objects ??= []).push({ id, kind: selectedKind, x, y, w: size, h: size, name: selectedKind, props: {} })
      })
      setSelectedObjectId(id)
      dragRef.current = { kind: 'object', layerId: layer.id, objectId: id, grabX: frac.x - x, grabY: frac.y - y }
      return
    }

    if (tool === 'fill') {
      const layer = activeTileLayer(l, selectedLayerId)
      if (!layer || !layer.visible || layer.locked || !layer.tiles) return
      const cell = toCell(e)
      const strokeId = newId()
      update((dd) => {
        const ly = dd.level.layers.find((z) => z.id === layer.id)
        if (!ly || ly.kind !== 'tiles' || !ly.tiles) return
        ly.tiles = floodFill(ly.tiles, dd.level.width, dd.level.height, cell.x, cell.y, selectedGid)
      }, 'paint:' + strokeId)
      return
    }

    if (tool === 'picker') {
      const layer = activeTileLayer(l, selectedLayerId)
      if (!layer || !layer.tiles) return
      const cell = toCell(e)
      const gid = layer.tiles[cell.y * l.width + cell.x] ?? 0
      if (gid > 0) setSelectedGid(gid)
      setTool('brush')
      return
    }

    if (tool === 'rect') {
      const layer = activeTileLayer(l, selectedLayerId)
      if (!layer || !layer.visible || layer.locked || !layer.tiles) return
      const cell = toCell(e)
      dragRef.current = { kind: 'rect', gid: selectedGid, layerId: layer.id, x0: cell.x, y0: cell.y, x1: cell.x, y1: cell.y }
      setRect({ x0: cell.x, y0: cell.y, x1: cell.x, y1: cell.y })
      return
    }

    // brush / eraser
    const layer = activeTileLayer(l, selectedLayerId)
    if (!layer || !layer.visible || layer.locked || !layer.tiles) return
    const cell = toCell(e)
    const gid = tool === 'eraser' ? 0 : selectedGid
    const strokeId = newId()
    dragRef.current = { kind: 'paint', strokeId, gid, layerId: layer.id, lastX: cell.x, lastY: cell.y }
    paintCell(layer.id, gid, cell.x, cell.y, strokeId)
  }

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>): void => {
    const drag = dragRef.current
    const l = levelRef.current
    if (drag) {
      if (drag.kind === 'pan') {
        setView({ x: drag.viewX + (e.clientX - drag.startX), y: drag.viewY + (e.clientY - drag.startY), zoom: viewRef.current.zoom })
        return
      }
      if (drag.kind === 'paint') {
        const cell = toCell(e)
        if (cell.x === drag.lastX && cell.y === drag.lastY) return
        for (const c of cellsOnLine(drag.lastX, drag.lastY, cell.x, cell.y)) paintCell(drag.layerId, drag.gid, c.x, c.y, drag.strokeId)
        drag.lastX = cell.x
        drag.lastY = cell.y
        return
      }
      if (drag.kind === 'rect') {
        const cell = toCell(e)
        drag.x1 = cell.x
        drag.y1 = cell.y
        setRect({ x0: drag.x0, y0: drag.y0, x1: drag.x1, y1: drag.y1 })
        return
      }
      if (drag.kind === 'object') {
        const frac = toFrac(e)
        let nx = frac.x - drag.grabX
        let ny = frac.y - drag.grabY
        if (!e.shiftKey) {
          nx = Math.round(nx * 2) / 2
          ny = Math.round(ny * 2) / 2
        }
        update((dd) => {
          const ly = dd.level.layers.find((z) => z.id === drag.layerId)
          if (!ly || ly.kind !== 'objects') return
          const o = (ly.objects ?? []).find((z) => z.id === drag.objectId)
          if (o) {
            o.x = nx
            o.y = ny
          }
        }, 'move:' + drag.objectId)
        return
      }
    }
    const cell = toCell(e)
    setHover(cell.x >= 0 && cell.y >= 0 && cell.x < l.width && cell.y < l.height ? cell : null)
  }

  const onPointerUp = (e: React.PointerEvent<HTMLCanvasElement>): void => {
    const drag = dragRef.current
    if (drag?.kind === 'rect') {
      const strokeId = newId()
      update((dd) => {
        const ly = dd.level.layers.find((z) => z.id === drag.layerId)
        if (ly && ly.kind === 'tiles' && ly.tiles) ly.tiles = rectFill(ly.tiles, dd.level.width, drag.x0, drag.y0, drag.x1, drag.y1, drag.gid)
      }, 'paint:' + strokeId)
    }
    dragRef.current = null
    setRect(null)
    setPanning(false)
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId)
  }

  const doResize = async (): Promise<void> => {
    const w = Math.round(Number(mapW))
    const h = Math.round(Number(mapH))
    if (!isFinite(w) || !isFinite(h) || w < 1 || h < 1) return
    if (w === level.width && h === level.height) return
    if (w < level.width || h < level.height) {
      if (!(await confirmDialog('Resize map?', { okLabel: 'Resize', danger: true, body: 'Shrinking removes tiles outside the new size. You can undo this with Ctrl+Z.' }))) return
    }
    update((dd) => (dd.level = resizeLevel(dd.level, w, h)), 'resize')
  }

  return (
    <div ref={rootRef} tabIndex={-1} className="pb-level-editor" onKeyDown={onKeyDown} onKeyUp={onKeyUp}>
      <div className="pb-level-topbar">
        <LiveInput className="pb-level-title-input" value={d.title} placeholder="Level name" onValue={(v) => update((dd) => (dd.title = v), 'title')} />
        <span className="pb-level-field">
          <span className="readonly">
            {level.width} x {level.height}
          </span>
          <input value={mapW} onChange={(e) => setMapW(e.target.value)} aria-label="Width" />
          <input value={mapH} onChange={(e) => setMapH(e.target.value)} aria-label="Height" />
          <button type="button" className="pb-btn small" onClick={() => void doResize()}>
            Resize
          </button>
        </span>
        <button type="button" className="pb-icon-btn" title="Undo" onClick={() => useWorkspace.getState().undo()}>
          <Undo2 size={16} />
        </button>
        <button type="button" className="pb-icon-btn" title="Redo" onClick={() => useWorkspace.getState().redo()}>
          <Redo2 size={16} />
        </button>
        <div className="pb-level-export">
          <button type="button" className="pb-btn small" onClick={() => setExportOpen((o) => !o)}>
            <Download size={14} /> Export
          </button>
          {exportOpen && (
            <div className="pb-level-export-menu">
              <button type="button" onClick={() => { setExportOpen(false); void exportLevelPng(level, d.title, images) }}>
                PNG image
              </button>
              <button type="button" onClick={() => { setExportOpen(false); void exportLevelTmj(level, d.title, d.images) }}>
                Tiled map (.tmj)
              </button>
              <button type="button" onClick={() => { setExportOpen(false); void exportLevelJson(level, d.title) }}>
                RoadWorks JSON
              </button>
            </div>
          )}
        </div>
      </div>
      <div className="pb-level-main">
        <div className="pb-level-tools">
          {TOOLS.map((t) => (
            <button key={t.id} type="button" className={`pb-level-tool ${tool === t.id ? 'on' : ''}`} title={t.title} onClick={() => setTool(t.id)}>
              <t.icon size={16} />
            </button>
          ))}
          {tool === 'object' && (
            <>
              <div className="pb-level-sep" />
              <div className="pb-level-obj-kinds">
                {OBJECT_KINDS.map((k) => (
                  <button key={k} type="button" className={`pb-level-kind ${selectedKind === k ? 'on' : ''}`} title={k} onClick={() => setSelectedKind(k)}>
                    <span className="dot" style={{ background: OBJECT_COLORS[k] }} />
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
        <div className="pb-level-canvas-wrap">
          <canvas
            ref={canvasRef}
            className={`pb-level-canvas ${tool === 'select' ? 'tool-select' : ''} ${panning ? 'panning' : ''}`}
            tabIndex={0}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            onPointerLeave={() => setHover(null)}
            onContextMenu={(e) => e.preventDefault()}
          />
        </div>
        <div className="pb-level-side">
          <div className="pb-level-side-scroll">
            <div className="pb-level-section">
              <h3>Layers</h3>
              <LayersPanel level={level} selectedLayerId={selectedLayerId} onSelect={setSelectedLayerId} update={update} />
            </div>
            <div className="pb-level-section">
              <h3>Tilesets</h3>
              <Palette level={level} imgEls={images} selectedGid={selectedGid} onSelect={setSelectedGid} update={update} />
            </div>
            {selectedObject && (
              <div className="pb-level-section">
                <h3>Object</h3>
                <ObjectProps key={selectedObject.id} level={level} objectId={selectedObject.id} update={update} />
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
