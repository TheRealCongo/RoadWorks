import { useEffect, useMemo, useRef, useState } from 'react'
import { Image as ImageIcon, RotateCw, Crop, Pen, Eraser, Move, Download, FolderOpen, Undo2, Maximize } from 'lucide-react'
import type { AssetInfo } from '@shared/api'
import type { Stroke } from '@shared/model'
import { newId } from '@shared/ids'
import { registerNode } from '../registry'
import { NODE_DEFAULTS } from '@shared/nodeDefaults'
import type { NodeViewProps } from '../types'
import { LiveInput } from '../../ui/LiveInput'
import { StrokeView } from '../../canvas/DrawingLayer'
import { hitStroke } from '../../features/draw/strokes'
import { assetUrl, fitSize, isAsset, MissingAsset } from '../media/assets'
import '../media/style.css'

interface ImageData {
  asset: AssetInfo | null
  caption: string
  rotation: 0 | 90 | 180 | 270
  /** Crop as fractions of the natural image (0-1). */
  crop?: { x: number; y: number; w: number; h: number }
  /** Annotation strokes in natural-image pixels. */
  strokes: Stroke[]
  natural?: { w: number; h: number }
  /** Set on creation so the node resizes to the image's aspect ratio once loaded. */
  fit?: boolean
}

const COLORS = ['#e5605a', '#f2c14e', '#5fbf8a', '#4fb3c9', '#6f8fe8', '#ffffff', '#111111']

/** Natural size after rotation and crop. */
function shownSize(d: ImageData): { w: number; h: number } {
  const n = d.natural ?? { w: 400, h: 300 }
  const c = d.crop ?? { x: 0, y: 0, w: 1, h: 1 }
  const w = n.w * c.w
  const h = n.h * c.h
  return d.rotation % 180 === 0 ? { w, h } : { w: h, h: w }
}

/** Renders the image with crop, rotation and annotations into a box. */
function ImageCanvas({ d, url }: { d: ImageData; url: string }): JSX.Element {
  const n = d.natural ?? { w: 400, h: 300 }
  const c = d.crop ?? { x: 0, y: 0, w: 1, h: 1 }
  const vb = `${c.x * n.w} ${c.y * n.h} ${c.w * n.w} ${c.h * n.h}`
  const rotated = d.rotation % 180 !== 0
  return (
    <svg viewBox={rotated ? `0 0 ${c.h * n.h} ${c.w * n.w}` : `0 0 ${c.w * n.w} ${c.h * n.h}`} preserveAspectRatio="xMidYMid meet" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }}>
      <g
        transform={
          d.rotation === 90
            ? `translate(${c.h * n.h} 0) rotate(90)`
            : d.rotation === 180
              ? `translate(${c.w * n.w} ${c.h * n.h}) rotate(180)`
              : d.rotation === 270
                ? `translate(0 ${c.w * n.w}) rotate(270)`
                : undefined
        }
      >
        <svg viewBox={vb} width={c.w * n.w} height={c.h * n.h} preserveAspectRatio="none" overflow="hidden">
          <image href={url} x={0} y={0} width={n.w} height={n.h} />
          {d.strokes.map((s) => (
            <StrokeView key={s.id} s={s} />
          ))}
        </svg>
      </g>
    </svg>
  )
}

function ImageView({ node, update, updateQuiet }: NodeViewProps<ImageData>): JSX.Element {
  const d = node.data
  const url = assetUrl(d.asset)
  const [broken, setBroken] = useState(false)
  useEffect(() => {
    if (!url || (d.natural && !d.fit)) return
    const img = new Image()
    img.onload = () => {
      const natural = { w: img.naturalWidth, h: img.naturalHeight }
      updateQuiet((n) => {
        ;(n.data as ImageData).natural = natural
        if ((n.data as ImageData).fit) {
          const s = fitSize(natural.w, natural.h, 480, 400)
          n.w = s.w
          n.h = s.h + ((n.data as ImageData).caption ? 32 : 0)
          delete (n.data as ImageData).fit
        }
      })
    }
    img.onerror = () => setBroken(true)
    img.src = url
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url])
  if (!d.asset || broken) return <MissingAsset name={d.asset?.name ?? 'image'} />
  return (
    <div className="pb-image">
      <div className="pb-image-frame">{d.natural ? <ImageCanvas d={d} url={url} /> : <img src={url} alt="" draggable={false} />}</div>
      {d.caption !== '' && (
        <div className="pb-image-caption nodrag">
          <LiveInput value={d.caption} placeholder="Caption" onValue={(v) => update((x) => { x.caption = v }, 'cap:' + node.id)} onKeyDown={(e) => e.stopPropagation()} />
        </div>
      )}
    </div>
  )
}

type Tool = 'pen' | 'eraser' | 'crop' | 'move'

function ImageEditor({ node, update, updateNode }: NodeViewProps<ImageData>): JSX.Element {
  const d = node.data
  const url = assetUrl(d.asset)
  const [tool, setTool] = useState<Tool>('pen')
  const [color, setColor] = useState('#e5605a')
  const [size, setSize] = useState(6)
  const [draft, setDraft] = useState<Stroke | null>(null)
  const [cropBox, setCropBox] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const boxRef = useRef<HTMLDivElement>(null)
  const n = d.natural ?? { w: 400, h: 300 }
  const [stage, setStage] = useState({ w: 800, h: 600 })
  useEffect(() => {
    const el = stageRef.current
    if (!el) return
    const ro = new ResizeObserver(() => setStage({ w: el.clientWidth - 48, h: el.clientHeight - 48 }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  // The editor shows the full, unrotated, uncropped image so drawing and cropping map 1:1.
  const scale = Math.min(stage.w / n.w, stage.h / n.h)
  const toImg = (e: React.PointerEvent): [number, number, number] => {
    const r = boxRef.current!.getBoundingClientRect()
    return [((e.clientX - r.left) / r.width) * n.w, ((e.clientY - r.top) / r.height) * n.h, e.pointerType === 'pen' ? e.pressure : 0.5]
  }
  const strokeId = useRef('')
  const shown = useMemo(() => shownSize(d), [d])
  return (
    <div className="pb-imged" onKeyDown={(e) => e.stopPropagation()}>
      <div ref={stageRef} className={`pb-imged-stage tool-${tool}`}>
        <div
          ref={boxRef}
          className="pb-imged-canvas"
          style={{ width: n.w * scale, height: n.h * scale }}
          onPointerDown={(e) => {
            if (e.button !== 0) return
            ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
            const p = toImg(e)
            if (tool === 'pen') setDraft({ id: newId(), kind: 'pen', points: [p], color, size: size / scale, opacity: 1 })
            else if (tool === 'crop') setCropBox({ x0: p[0], y0: p[1], x1: p[0], y1: p[1] })
            else if (tool === 'eraser') {
              strokeId.current = newId()
              const hit = d.strokes.filter((s) => hitStroke(s, p[0], p[1], 8 / scale)).map((s) => s.id)
              if (hit.length) update((x) => { x.strokes = x.strokes.filter((s) => !hit.includes(s.id)) }, 'erase:' + strokeId.current)
            }
          }}
          onPointerMove={(e) => {
            if (!(e.buttons & 1)) return
            const p = toImg(e)
            if (tool === 'pen' && draft) setDraft({ ...draft, points: [...draft.points, p] })
            else if (tool === 'crop' && cropBox) setCropBox({ ...cropBox, x1: p[0], y1: p[1] })
            else if (tool === 'eraser') {
              const hit = d.strokes.filter((s) => hitStroke(s, p[0], p[1], 8 / scale)).map((s) => s.id)
              if (hit.length) update((x) => { x.strokes = x.strokes.filter((s) => !hit.includes(s.id)) }, 'erase:' + strokeId.current)
            }
          }}
          onPointerUp={() => {
            if (draft) {
              const s = draft
              setDraft(null)
              update((x) => { x.strokes.push(s) })
            }
            if (cropBox) {
              const x0 = Math.max(0, Math.min(cropBox.x0, cropBox.x1)) / n.w
              const y0 = Math.max(0, Math.min(cropBox.y0, cropBox.y1)) / n.h
              const x1 = Math.min(n.w, Math.max(cropBox.x0, cropBox.x1)) / n.w
              const y1 = Math.min(n.h, Math.max(cropBox.y0, cropBox.y1)) / n.h
              setCropBox(null)
              if (x1 - x0 > 0.02 && y1 - y0 > 0.02) update((x) => { x.crop = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } })
            }
          }}
        >
          <img src={url} alt="" draggable={false} />
          <svg viewBox={`0 0 ${n.w} ${n.h}`}>
            {d.strokes.map((s) => (
              <StrokeView key={s.id} s={s} />
            ))}
            {draft && <StrokeView s={draft} />}
          </svg>
          {d.crop && !cropBox && (
            <div className="pb-imged-crop" style={{ left: `${d.crop.x * 100}%`, top: `${d.crop.y * 100}%`, width: `${d.crop.w * 100}%`, height: `${d.crop.h * 100}%` }} />
          )}
          {cropBox && (
            <div
              className="pb-imged-crop"
              style={{
                left: `${(Math.min(cropBox.x0, cropBox.x1) / n.w) * 100}%`,
                top: `${(Math.min(cropBox.y0, cropBox.y1) / n.h) * 100}%`,
                width: `${(Math.abs(cropBox.x1 - cropBox.x0) / n.w) * 100}%`,
                height: `${(Math.abs(cropBox.y1 - cropBox.y0) / n.h) * 100}%`
              }}
            />
          )}
        </div>
      </div>
      <aside className="pb-imged-side">
        <h4>Tools</h4>
        <div className="pb-imged-tools">
          <button className={`pb-btn small ${tool === 'pen' ? 'on' : ''}`} onClick={() => setTool('pen')}><Pen size={13} /> Draw</button>
          <button className={`pb-btn small ${tool === 'eraser' ? 'on' : ''}`} onClick={() => setTool('eraser')}><Eraser size={13} /> Erase</button>
          <button className={`pb-btn small ${tool === 'crop' ? 'on' : ''}`} onClick={() => setTool('crop')}><Crop size={13} /> Crop</button>
        </div>
        {tool === 'pen' && (
          <>
            <div className="pb-imged-colors">
              {COLORS.map((c) => (
                <button key={c} className={`pb-swatch ${c === color ? 'on' : ''}`} style={{ background: c }} onClick={() => setColor(c)} />
              ))}
            </div>
            <label className="pb-field">
              <span>Size</span>
              <input type="range" min={2} max={30} value={size} onChange={(e) => setSize(Number(e.target.value))} />
            </label>
          </>
        )}
        <h4>Image</h4>
        <div className="pb-imged-tools">
          <button className="pb-btn small" onClick={() => update((x) => { x.rotation = (((x.rotation + 90) % 360) as ImageData['rotation']) })}><RotateCw size={13} /> Rotate</button>
          {d.crop && <button className="pb-btn small" onClick={() => update((x) => { delete x.crop })}><Undo2 size={13} /> Remove crop</button>}
          {d.strokes.length > 0 && <button className="pb-btn small" onClick={() => update((x) => { x.strokes = [] })}><Eraser size={13} /> Clear drawing</button>}
          <button
            className="pb-btn small"
            onClick={() =>
              updateNode((nd) => {
                const s = fitSize(shown.w, shown.h, 640, 520)
                nd.w = s.w
                nd.h = s.h + ((nd.data as ImageData).caption ? 32 : 0)
              })
            }
          >
            <Maximize size={13} /> Fit node to image
          </button>
        </div>
        <h4>Caption</h4>
        <LiveInput value={d.caption} placeholder="Add a caption" onValue={(v) => update((x) => { x.caption = v }, 'cap:' + node.id)} />
        <h4>File</h4>
        <div className="pb-imged-meta">
          {d.asset?.name}
          <br />
          {n.w} × {n.h} px
        </div>
        <div className="pb-imged-tools">
          <button className="pb-btn small" onClick={() => d.asset && void window.pb.asset.exportTo(d.asset.id, d.asset.ext, d.asset.name)}><Download size={13} /> Save a copy</button>
          <button className="pb-btn small" onClick={() => d.asset && void window.pb.asset.reveal(d.asset.id)}><FolderOpen size={13} /> Show file</button>
        </div>
      </aside>
      <span hidden><Move /></span>
    </div>
  )
}

registerNode<ImageData>({
  type: 'image',
  label: 'Image',
  icon: ImageIcon,
  category: 'media',
  description: 'A picture with crop, rotate and drawing on top. Paste or drop images onto the board.',
  defaultSize: { w: 360, h: 260 },
  minSize: { w: 80, h: 60 },
  dataVersion: 1,
  editable: false,
  heavy: true,
  hidden: true,
  createData: NODE_DEFAULTS.image as () => ImageData,
  Component: ImageView,
  FocusEditor: ImageEditor,
  toText: (d) => [d.caption || d.asset?.name || 'Image'].join('\n'),
  assetRefs: (d) => (d.asset ? [d.asset.id] : []),
  dropPriority: 20,
  fromDrop: (f) => (f.asset && isAsset(f.asset) && /^image\/(png|jpe?g|gif|webp|bmp|svg\+xml|avif|x-icon|vnd\.microsoft\.icon)$/.test(f.asset.mime) ? { asset: f.asset, caption: '', rotation: 0, strokes: [], fit: true } : null)
})
