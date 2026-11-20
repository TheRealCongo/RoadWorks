import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js'
import { Boxes, Box, Triangle, Cylinder, Footprints, Square, Circle, Move3d, Rotate3d, Scaling, Copy, FlipHorizontal, Trash2, Download, PersonStanding } from 'lucide-react'
import { newId } from '@shared/ids'
import { registerNode } from '../registry'
import type { NodeViewProps } from '../types'
import { LiveInput } from '../../ui/LiveInput'
import { Viewer } from '../../features/three/viewer'
import { assetUrl, canvasToAsset } from '../media/assets'
import { notify } from '../../store/notices'
import { applyTransform, buildMesh, GB_COLORS, humanFigure, PRIM_LABEL, PRIM_SIZE, readTransform, sceneBounds, toGlb, toObj, type GBObject, type GreyboxData, type Prim } from './scene'
import './style.css'

const PRIM_ICON: Record<Prim, typeof Box> = { box: Box, wedge: Triangle, cylinder: Cylinder, stairs: Footprints, plane: Square, sphere: Circle }

function GreyboxPreview({ node }: NodeViewProps<GreyboxData>): JSX.Element {
  const d = node.data
  return (
    <div className="pb-gb">
      <div className="pb-gb-stage">
        {d.thumb ? <img src={assetUrl(d.thumb)} alt="" draggable={false} /> : (
          <div className="pb-gb-empty">
            <Boxes size={30} />
            <span>{d.objects.length ? 'Open to see the block-out' : 'Double-click to start blocking out'}</span>
          </div>
        )}
      </div>
      <div className="pb-gb-foot">
        <span className="name">{d.title || 'Greybox'}</span>
        <span>{d.objects.length} block{d.objects.length === 1 ? '' : 's'}</span>
      </div>
    </div>
  )
}

type Mode = 'translate' | 'rotate' | 'scale'
type ViewName = 'persp' | 'top' | 'front' | 'side'

function GreyboxEditor({ node, update, updateQuiet }: NodeViewProps<GreyboxData>): JSX.Element {
  const d = node.data
  const host = useRef<HTMLDivElement>(null)
  const viewer = useRef<Viewer | null>(null)
  const tc = useRef<TransformControls | null>(null)
  const meshes = useRef(new Map<string, THREE.Mesh>())
  const figure = useRef<THREE.Group | null>(null)
  const dataRef = useRef(d)
  dataRef.current = d
  const updateRef = useRef(update)
  updateRef.current = update
  const quietRef = useRef(updateQuiet)
  quietRef.current = updateQuiet
  const [sel, setSel] = useState<string | null>(null)
  const [mode, setMode] = useState<Mode>('translate')
  const [view, setView] = useState<ViewName>('persp')
  const selRef = useRef<string | null>(null)
  selRef.current = sel

  const [glError, setGlError] = useState<string | null>(null)
  // Set up the 3D scene once.
  useEffect(() => {
    let v: Viewer
    try {
      v = new Viewer(host.current!, { background: getComputedStyle(document.documentElement).getPropertyValue('--pb-canvas').trim() || '#20272e', preserve: true })
    } catch (e) {
      setGlError(`3D view is not available on this PC (${(e as Error).message}). You can still edit the blocks in the list.`)
      return
    }
    viewer.current = v
    v.grid.scale.setScalar(5)
    const grid2 = new THREE.GridHelper(100, 100, 0x3a4450, 0x2a323a)
    grid2.userData.helper = true
    v.scene.add(grid2)
    v.grid.visible = false
    const t = new TransformControls(v.camera, v.renderer.domElement)
    t.setTranslationSnap(dataRef.current.snap)
    t.setRotationSnap(THREE.MathUtils.degToRad(15))
    t.setScaleSnap(dataRef.current.snap)
    t.addEventListener('dragging-changed', (e) => {
      v.controls.enabled = !(e as unknown as { value: boolean }).value
      if (!(e as unknown as { value: boolean }).value) {
        const obj = t.object
        const id = obj?.userData.gbId as string | undefined
        if (!obj || !id) return
        const tr = readTransform(obj)
        updateRef.current((x) => {
          const o = x.objects.find((y) => y.id === id)
          if (o) Object.assign(o, tr)
        })
      }
    })
    t.addEventListener('change', () => v.invalidate())
    v.scene.add(t.getHelper())
    tc.current = t
    const fig = humanFigure()
    fig.position.set(-2, 0, 2)
    v.scene.add(fig)
    figure.current = fig
    // Click to select
    const ray = new THREE.Raycaster()
    let downAt = { x: 0, y: 0 }
    const el = v.renderer.domElement
    const onDown = (e: PointerEvent): void => {
      downAt = { x: e.clientX, y: e.clientY }
    }
    const onUp = (e: PointerEvent): void => {
      if (Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) > 4 || t.dragging) return
      const r = el.getBoundingClientRect()
      ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), v.active)
      const hits = ray.intersectObjects([...meshes.current.values()], false)
      setSel((hits[0]?.object.userData.gbId as string) ?? null)
    }
    el.addEventListener('pointerdown', onDown)
    el.addEventListener('pointerup', onUp)
    const b = sceneBounds(dataRef.current.objects)
    if (!b.isEmpty()) {
      const helper = new THREE.Mesh(new THREE.BoxGeometry(b.max.x - b.min.x, b.max.y - b.min.y, b.max.z - b.min.z))
      helper.position.copy(b.getCenter(new THREE.Vector3()))
      v.frame(helper)
    } else {
      v.camera.position.set(10, 8, 12)
      v.controls.target.set(0, 0, 0)
    }
    return () => {
      el.removeEventListener('pointerdown', onDown)
      el.removeEventListener('pointerup', onUp)
      // Board thumbnail of the final state.
      t.detach()
      t.getHelper().visible = false
      fig.visible = false
      const snap = v.snapshot(480)
      v.dispose()
      meshes.current.clear()
      if (dataRef.current.objects.length) {
        void canvasToAsset(snap, `${dataRef.current.title || 'greybox'} preview.png`).then((a) => quietRef.current((n) => { n.data.thumb = a }))
      }
    }
  }, [])

  // Sync meshes with data (also handles undo/redo).
  useEffect(() => {
    const v = viewer.current
    if (!v) return
    const seen = new Set<string>()
    for (const o of d.objects) {
      seen.add(o.id)
      let m = meshes.current.get(o.id)
      if (m && (m.userData.prim !== o.prim || m.userData.steps !== o.steps)) {
        v.scene.remove(m)
        meshes.current.delete(o.id)
        m = undefined
      }
      if (!m) {
        m = buildMesh(o)
        m.userData.prim = o.prim
        m.userData.steps = o.steps
        v.scene.add(m)
        meshes.current.set(o.id, m)
      } else if (!tc.current?.dragging) applyTransform(m, o)
    }
    for (const [id, m] of meshes.current) if (!seen.has(id)) {
      v.scene.remove(m)
      meshes.current.delete(id)
    }
    v.invalidate()
  }, [d.objects])

  useEffect(() => {
    const t = tc.current
    if (!t) return
    const m = sel ? meshes.current.get(sel) : undefined
    if (m) t.attach(m)
    else t.detach()
    t.setMode(mode)
    t.setTranslationSnap(d.snap || null)
    t.setScaleSnap(d.snap || null)
    viewer.current?.invalidate()
  }, [sel, mode, d.snap, d.objects])

  useEffect(() => {
    if (figure.current) figure.current.visible = d.showFigure
    viewer.current?.invalidate()
  }, [d.showFigure])

  useEffect(() => {
    const v = viewer.current
    if (!v || !tc.current) return
    const b = sceneBounds(d.objects)
    const center = b.isEmpty() ? new THREE.Vector3() : b.getCenter(new THREE.Vector3())
    const extent = b.isEmpty() ? 10 : Math.max(b.max.x - b.min.x, b.max.y - b.min.y, b.max.z - b.min.z, 4)
    v.setView(view, center, extent)
    tc.current.camera = v.active
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view])

  const add = (prim: Prim): void => {
    const target = viewer.current?.controls.target ?? new THREE.Vector3()
    const snap = (n: number): number => (d.snap ? Math.round(n / d.snap) * d.snap : n)
    const o: GBObject = {
      id: newId(),
      name: `${PRIM_LABEL[prim]} ${d.objects.filter((x) => x.prim === prim).length + 1}`,
      prim,
      pos: [snap(target.x), 0, snap(target.z)],
      rot: [0, 0, 0],
      size: [...PRIM_SIZE[prim]],
      color: prim === 'plane' ? '#6b7480' : GB_COLORS[0],
      ...(prim === 'stairs' ? { steps: 10 } : {})
    }
    update((x) => { x.objects.push(o) })
    setSel(o.id)
  }
  const selected = d.objects.find((o) => o.id === sel) ?? null
  const patch = (fn: (o: GBObject) => void, key?: string): void => update((x) => { const o = x.objects.find((y) => y.id === sel); if (o) fn(o) }, key)
  const duplicate = (): void => {
    if (!selected) return
    const o: GBObject = { ...JSON.parse(JSON.stringify(selected)), id: newId(), name: selected.name + ' copy', pos: [selected.pos[0] + (d.snap || 1), selected.pos[1], selected.pos[2]] }
    update((x) => { x.objects.push(o) })
    setSel(o.id)
  }
  const remove = (): void => {
    if (!selected) return
    update((x) => { x.objects = x.objects.filter((o) => o.id !== selected.id) })
    setSel(null)
  }
  const bounds = sceneBounds(d.objects)
  const dims = bounds.isEmpty() ? null : bounds.getSize(new THREE.Vector3())

  const save = async (kind: 'glb' | 'obj'): Promise<void> => {
    if (!d.objects.length) return void notify('warn', 'Add some blocks first.')
    const name = (d.title || 'greybox').replace(/[<>:"/\\|?*]+/g, '') + '.' + kind
    const path = await window.pb.app.saveDialog(name, [{ name: kind === 'glb' ? 'glTF binary' : 'Wavefront OBJ', extensions: [kind] }])
    if (!path) return
    try {
      if (kind === 'glb') await window.pb.file.writeBytes(path, await toGlb(d.objects))
      else await window.pb.file.writeText(path, await toObj(d.objects))
      notify('ok', `Exported ${d.objects.length} blocks in metres, Y up.`, { label: 'Show file', run: () => void window.pb.app.showItemInFolder(path) })
    } catch (e) {
      notify('error', `Export failed: ${(e as Error).message}`)
    }
  }

  return (
    <div
      className="pb-gbed"
      tabIndex={0}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return
        const k = e.key.toLowerCase()
        if (k === 'w') setMode('translate')
        else if (k === 'e') setMode('rotate')
        else if (k === 'r') setMode('scale')
        else if (k === 'delete' || k === 'backspace') remove()
        else if (k === 'd' && (e.ctrlKey || e.metaKey)) {
          e.preventDefault()
          duplicate()
        } else if (k === 'escape') setSel(null)
        else if (k === 'f' && selected) {
          const m = meshes.current.get(selected.id)
          if (m) viewer.current?.frame(m)
        }
      }}
    >
      <div className="pb-gbed-bar">
        {(Object.keys(PRIM_LABEL) as Prim[]).map((p) => {
          const I = PRIM_ICON[p]
          return (
            <button key={p} className="pb-btn small" onClick={() => add(p)} title={`Add ${PRIM_LABEL[p].toLowerCase()}`}>
              <I size={14} /> {PRIM_LABEL[p]}
            </button>
          )
        })}
        <span className="sep" />
        <div className="pb-seg">
          <button className={mode === 'translate' ? 'on' : ''} title="Move (W)" onClick={() => setMode('translate')}><Move3d size={14} /></button>
          <button className={mode === 'rotate' ? 'on' : ''} title="Rotate (E)" onClick={() => setMode('rotate')}><Rotate3d size={14} /></button>
          <button className={mode === 'scale' ? 'on' : ''} title="Resize (R)" onClick={() => setMode('scale')}><Scaling size={14} /></button>
        </div>
        <label className="pb-gbed-snap">
          Snap
          <select value={d.snap} onChange={(e) => { const v = Number(e.target.value); update((x) => { x.snap = v }) }}>
            <option value={0}>Off</option>
            <option value={0.25}>0.25 m</option>
            <option value={0.5}>0.5 m</option>
            <option value={1}>1 m</option>
            <option value={2}>2 m</option>
          </select>
        </label>
        <div className="pb-seg">
          {(['persp', 'top', 'front', 'side'] as ViewName[]).map((vn) => (
            <button key={vn} className={view === vn ? 'on' : ''} onClick={() => setView(vn)}>{vn === 'persp' ? '3D' : vn[0].toUpperCase() + vn.slice(1)}</button>
          ))}
        </div>
        <button className={`pb-btn small ${d.showFigure ? 'on' : ''}`} title="1.8 m person for scale" onClick={() => update((x) => { x.showFigure = !x.showFigure })}>
          <PersonStanding size={14} /> Person
        </button>
        <span className="grow" />
        <button className="pb-btn small" onClick={() => void save('glb')}><Download size={13} /> .glb</button>
        <button className="pb-btn small" onClick={() => void save('obj')}><Download size={13} /> .obj</button>
      </div>
      <div className="pb-gbed-body">
        <div className="pb-gbed-stage" ref={host}>
          {glError && <div className="pb-gbed-hint">{glError}</div>}
          {!glError && d.objects.length === 0 && <div className="pb-gbed-hint">Add a box, ramp or stairs from the toolbar. W move, E rotate, R resize, F focus, Ctrl+D duplicate.</div>}
          {dims && <div className="pb-gbed-dims">Whole block-out {dims.x.toFixed(1)} × {dims.y.toFixed(1)} × {dims.z.toFixed(1)} m</div>}
        </div>
        <aside className="pb-gbed-side">
          <LiveInput className="pb-gbed-title" value={d.title} placeholder="Greybox" onValue={(v) => update((x) => { x.title = v }, 'title')} />
          <div className="pb-gbed-list">
            {d.objects.map((o) => {
              const I = PRIM_ICON[o.prim]
              return (
                <button key={o.id} className={o.id === sel ? 'on' : ''} onClick={() => setSel(o.id)}>
                  <I size={13} /> <span>{o.name}</span>
                </button>
              )
            })}
          </div>
          {selected && (
            <div className="pb-gbed-props">
              <LiveInput value={selected.name} onValue={(v) => patch((o) => { o.name = v }, 'name:' + selected.id)} />
              {(['Width', 'Height', 'Depth'] as const).map((lab, i) => (
                <label key={lab} className="pb-field">
                  <span>{lab} (m)</span>
                  <input type="number" step={0.25} min={0.01} value={selected.size[i]} onChange={(e) => { const v = Math.max(0.01, Number(e.target.value)); patch((o) => { o.size[i] = v }, 'size' + i + ':' + selected.id) }} />
                </label>
              ))}
              {(['X', 'Y', 'Z'] as const).map((lab, i) => (
                <label key={lab} className="pb-field">
                  <span>Position {lab}</span>
                  <input type="number" step={0.25} value={selected.pos[i]} onChange={(e) => { const v = Number(e.target.value); patch((o) => { o.pos[i] = v }, 'pos' + i + ':' + selected.id) }} />
                </label>
              ))}
              <label className="pb-field">
                <span>Turn (°)</span>
                <input type="number" step={15} value={selected.rot[1]} onChange={(e) => { const v = Number(e.target.value); patch((o) => { o.rot[1] = v }, 'rot:' + selected.id) }} />
              </label>
              {selected.prim === 'stairs' && (
                <label className="pb-field">
                  <span>Steps</span>
                  <input type="number" min={1} max={64} value={selected.steps ?? 10} onChange={(e) => { const v = Math.max(1, Math.min(64, Number(e.target.value))); patch((o) => { o.steps = v }) }} />
                </label>
              )}
              <div className="pb-imged-colors">
                {GB_COLORS.map((c) => (
                  <button key={c} className={`pb-swatch ${c === selected.color ? 'on' : ''}`} style={{ background: c }} onClick={() => patch((o) => { o.color = c })} />
                ))}
              </div>
              <div className="pb-gbed-actions">
                <button className="pb-btn small" onClick={duplicate}><Copy size={13} /> Duplicate</button>
                <button className="pb-btn small" onClick={() => {
                  if (!selected) return
                  const o: GBObject = { ...JSON.parse(JSON.stringify(selected)), id: newId(), name: selected.name + ' mirror', pos: [-selected.pos[0], selected.pos[1], selected.pos[2]], rot: [selected.rot[0], -selected.rot[1], -selected.rot[2]] }
                  update((x) => { x.objects.push(o) })
                  setSel(o.id)
                }}><FlipHorizontal size={13} /> Mirror</button>
                <button className="pb-btn small danger" onClick={remove}><Trash2 size={13} /> Delete</button>
              </div>
            </div>
          )}
        </aside>
      </div>
    </div>
  )
}

registerNode<GreyboxData>({
  type: 'greybox',
  label: 'Greybox',
  icon: Boxes,
  category: 'gamedev',
  description: 'Block out a level in 3D with boxes, ramps and stairs, then export .glb or .obj for Blender or Workbench.',
  defaultSize: { w: 420, h: 320 },
  minSize: { w: 200, h: 160 },
  dataVersion: 1,
  editable: false,
  heavy: true,
  createData: () => ({ title: '', objects: [], snap: 0.5, showFigure: true }),
  Component: GreyboxPreview,
  FocusEditor: GreyboxEditor,
  toText: (d) => [d.title || 'Greybox', ...d.objects.map((o) => o.name)].join('\n'),
  assetRefs: (d) => (d.thumb ? [d.thumb.id] : [])
})
