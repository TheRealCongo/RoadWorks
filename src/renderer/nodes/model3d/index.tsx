import { useEffect, useRef, useState } from 'react'
import { create } from 'zustand'
import { Box, Play, RotateCcw, Grid3x3, Camera, Download } from 'lucide-react'
import type * as THREE from 'three'
import type { AssetInfo } from '@shared/api'
import { registerNode } from '../registry'
import type { NodeViewProps } from '../types'
import { assetUrl, canvasToAsset, MissingAsset } from '../media/assets'
import { Viewer, loadModel, setWireframe, formatDims, countTriangles } from '../../features/three/viewer'
import { notify } from '../../store/notices'
import '../media/style.css'
import './style.css'

interface ModelData {
  asset: AssetInfo | null
  thumb?: AssetInfo
  wireframe: boolean
  title: string
}

/** Only one model plays live on the canvas at a time (WebGL contexts are limited). */
const useActive = create<{ id: string | null; why: 'thumb' | 'user'; set(id: string | null, why?: 'thumb' | 'user'): void }>((set) => ({
  id: null,
  why: 'user',
  set: (id, why = 'user') => set({ id, why })
}))

function useModelViewer(host: React.RefObject<HTMLDivElement | null>, d: ModelData, opts: { background?: string; onReady?(v: Viewer, obj: THREE.Object3D, box: THREE.Box3): void }): { error: string | null; loading: boolean } {
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const ready = useRef(opts.onReady)
  ready.current = opts.onReady
  useEffect(() => {
    if (!host.current || !d.asset) return
    let v: Viewer
    try {
      v = new Viewer(host.current, { background: opts.background, preserve: true })
    } catch (e) {
      setError(`3D view is not available on this PC (${(e as Error).message})`)
      setLoading(false)
      return
    }
    let alive = true
    loadModel(assetUrl(d.asset), d.asset.ext)
      .then((obj) => {
        if (!alive) return
        setWireframe(obj, d.wireframe)
        v.scene.add(obj)
        const box = v.frame(obj)
        setLoading(false)
        ready.current?.(v, obj, box)
      })
      .catch((e) => alive && (setError(String(e?.message ?? e)), setLoading(false)))
    return () => {
      alive = false
      v.dispose()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [d.asset?.id])
  return { error, loading }
}

function LiveMini({ node, updateQuiet }: NodeViewProps<ModelData>): JSX.Element {
  const host = useRef<HTMLDivElement>(null)
  const { error, loading } = useModelViewer(host, node.data, {
    onReady: (v) => {
      if (node.data.thumb) return
      setTimeout(() => {
        void canvasToAsset(v.snapshot(480), `${node.data.title || 'model'} thumbnail.png`).then((a) => updateQuiet((n) => { n.data.thumb = a }))
      }, 200)
    }
  })
  return (
    <div className="pb-model-live nodrag nowheel" ref={host}>
      {loading && <div className="pb-model-overlay">Loading model…</div>}
      {error && <div className="pb-model-overlay err">{error}</div>}
    </div>
  )
}

function ModelView(p: NodeViewProps<ModelData>): JSX.Element {
  const { node, selected } = p
  const d = node.data
  const active = useActive((s) => s.id === node.id)
  useEffect(() => {
    if (!selected && active && useActive.getState().why === 'user') useActive.getState().set(null)
  }, [selected, active])
  // First time: render a thumbnail by playing once.
  useEffect(() => {
    if (d.asset && !d.thumb && !useActive.getState().id) useActive.getState().set(node.id, 'thumb')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [d.asset?.id, d.thumb?.id])
  // Once the thumbnail exists, stop the live view unless the user asked to orbit.
  useEffect(() => {
    if (d.thumb && active && useActive.getState().why === 'thumb') useActive.getState().set(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [d.thumb?.id])
  if (!d.asset) return <MissingAsset name="3D model" />
  return (
    <div className="pb-model">
      <div className="pb-model-stage">
        {active ? (
          <LiveMini {...p} />
        ) : d.thumb ? (
          <img src={assetUrl(d.thumb)} alt="" draggable={false} />
        ) : (
          <div className="pb-model-overlay"><Box size={28} /></div>
        )}
        {!active && (
          <button className="pb-model-play nodrag" title="Orbit here" onClick={() => useActive.getState().set(node.id)}>
            <Play size={14} /> Orbit
          </button>
        )}
      </div>
      <div className="pb-model-foot">
        <span className="name">{d.title || d.asset.name}</span>
        <span className="ext">{d.asset.ext.toUpperCase()}</span>
      </div>
    </div>
  )
}

function ModelEditor({ node, update }: NodeViewProps<ModelData>): JSX.Element {
  const d = node.data
  const host = useRef<HTMLDivElement>(null)
  const [info, setInfo] = useState<{ dims: string; tris: number } | null>(null)
  const viewer = useRef<Viewer | null>(null)
  const model = useRef<THREE.Object3D | null>(null)
  const [grid, setGrid] = useState(true)
  const { error, loading } = useModelViewer(host, d, {
    onReady: (v, obj, box) => {
      viewer.current = v
      model.current = obj
      setInfo({ dims: formatDims(box), tris: countTriangles(obj) })
    }
  })
  useEffect(() => {
    if (model.current && viewer.current) {
      setWireframe(model.current, d.wireframe)
      viewer.current.invalidate()
    }
  }, [d.wireframe])
  useEffect(() => {
    if (viewer.current) {
      viewer.current.grid.visible = grid
      viewer.current.invalidate()
    }
  }, [grid])
  if (!d.asset) return <MissingAsset name="3D model" />
  return (
    <div className="pb-modeled" onKeyDown={(e) => e.stopPropagation()}>
      <div className="pb-modeled-bar">
        <button className={`pb-btn small ${d.wireframe ? 'on' : ''}`} onClick={() => update((x) => { x.wireframe = !x.wireframe })}>Wireframe</button>
        <button className={`pb-btn small ${grid ? 'on' : ''}`} onClick={() => setGrid((g) => !g)}><Grid3x3 size={13} /> Grid</button>
        <button className="pb-btn small" onClick={() => model.current && viewer.current?.frame(model.current)}><RotateCcw size={13} /> Reset view</button>
        <button
          className="pb-btn small"
          onClick={async () => {
            if (!viewer.current) return
            const a = await canvasToAsset(viewer.current.snapshot(480), `${d.title || 'model'} thumbnail.png`)
            update((x) => { x.thumb = a })
            notify('ok', 'Board preview updated to this view.')
          }}
        >
          <Camera size={13} /> Use this view on the board
        </button>
        <button className="pb-btn small" onClick={() => d.asset && void window.pb.asset.exportTo(d.asset.id, d.asset.ext, d.asset.name)}><Download size={13} /> Save a copy</button>
        <span className="grow" />
        {info && (
          <span className="pb-modeled-info">
            Size {info.dims} (model units), {info.tris.toLocaleString()} triangles
          </span>
        )}
      </div>
      <div className="pb-modeled-stage" ref={host}>
        {loading && <div className="pb-model-overlay">Loading model…</div>}
        {error && <div className="pb-model-overlay err">{error}</div>}
      </div>
      <div className="pb-modeled-hint">Drag to orbit, right-drag to pan, wheel to zoom.</div>
    </div>
  )
}

registerNode<ModelData>({
  type: 'model3d',
  label: '3D model',
  icon: Box,
  category: 'media',
  description: 'A glTF/GLB, OBJ, FBX or STL model you can orbit around. Drop a model file onto the board.',
  defaultSize: { w: 360, h: 300 },
  minSize: { w: 180, h: 150 },
  dataVersion: 1,
  editable: false,
  heavy: true,
  hidden: true,
  createData: () => ({ asset: null, wireframe: false, title: '' }),
  Component: ModelView,
  FocusEditor: ModelEditor,
  toText: (d) => d.title || d.asset?.name || '3D model',
  assetRefs: (d) => [d.asset?.id, d.thumb?.id].filter(Boolean) as string[],
  dropPriority: 20,
  fromDrop: (f) => (f.asset && ['glb', 'gltf', 'obj', 'fbx', 'stl'].includes(f.asset.ext) ? { asset: f.asset, wireframe: false, title: f.asset.name.replace(/\.[^.]+$/, '') } : null)
})
