import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'

/** A small three.js viewport: renderer, camera, orbit controls, lights and a ground grid. */
export class Viewer {
  readonly renderer: THREE.WebGLRenderer
  readonly scene = new THREE.Scene()
  readonly camera: THREE.PerspectiveCamera
  readonly ortho: THREE.OrthographicCamera
  /** The camera being rendered (perspective or orthographic). */
  active: THREE.Camera
  readonly controls: OrbitControls
  readonly grid: THREE.GridHelper
  private ro: ResizeObserver
  private raf = 0
  private dirty = true
  private disposed = false

  constructor(readonly host: HTMLElement, opts: { background?: string; preserve?: boolean } = {}) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: !opts.background, preserveDrawingBuffer: !!opts.preserve })
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1))
    this.renderer.outputColorSpace = THREE.SRGBColorSpace
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    if (opts.background) this.scene.background = new THREE.Color(opts.background)
    host.appendChild(this.renderer.domElement)
    this.renderer.domElement.style.display = 'block'
    this.camera = new THREE.PerspectiveCamera(45, 1, 0.01, 5000)
    this.camera.position.set(4, 3, 6)
    this.ortho = new THREE.OrthographicCamera(-10, 10, 10, -10, -5000, 5000)
    this.active = this.camera
    this.controls = new OrbitControls(this.camera, this.renderer.domElement)
    this.controls.enableDamping = true
    this.controls.addEventListener('change', () => this.invalidate())
    const hemi = new THREE.HemisphereLight(0xdfe8ff, 0x3a3226, 1.1)
    const sun = new THREE.DirectionalLight(0xffffff, 1.6)
    sun.position.set(5, 10, 7)
    this.scene.add(hemi, sun)
    this.grid = new THREE.GridHelper(20, 20, 0x5a6672, 0x2f3740)
    this.scene.add(this.grid)
    this.ro = new ResizeObserver(() => this.resize())
    this.ro.observe(host)
    this.resize()
    const loop = (): void => {
      if (this.disposed) return
      this.raf = requestAnimationFrame(loop)
      const moving = this.controls.update()
      if (this.dirty || moving) {
        this.dirty = false
        this.renderer.render(this.scene, this.active)
      }
    }
    loop()
  }

  invalidate(): void {
    this.dirty = true
  }

  resize(): void {
    const w = Math.max(1, this.host.clientWidth)
    const h = Math.max(1, this.host.clientHeight)
    this.renderer.setSize(w, h, false)
    this.renderer.domElement.style.width = '100%'
    this.renderer.domElement.style.height = '100%'
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
    this.updateOrtho()
    this.invalidate()
  }

  private orthoHalf = 10

  private updateOrtho(): void {
    const w = Math.max(1, this.host.clientWidth)
    const h = Math.max(1, this.host.clientHeight)
    const a = w / h
    this.ortho.left = -this.orthoHalf * a
    this.ortho.right = this.orthoHalf * a
    this.ortho.top = this.orthoHalf
    this.ortho.bottom = -this.orthoHalf
    this.ortho.updateProjectionMatrix()
  }

  /** Switches between the perspective view and orthographic top/front/side views. */
  setView(view: 'persp' | 'top' | 'front' | 'side', target: THREE.Vector3, extent: number): void {
    if (view === 'persp') {
      this.active = this.camera
      this.controls.object = this.camera
      this.controls.enableRotate = true
    } else {
      this.orthoHalf = Math.max(1, extent * 0.65)
      this.updateOrtho()
      this.ortho.zoom = 1
      const d = extent * 4 + 10
      const pos = view === 'top' ? new THREE.Vector3(0, d, 0.0001) : view === 'front' ? new THREE.Vector3(0, 0, d) : new THREE.Vector3(d, 0, 0)
      this.ortho.position.copy(target).add(pos)
      this.ortho.up.set(0, 1, 0)
      if (view === 'top') this.ortho.up.set(0, 0, -1)
      this.ortho.lookAt(target)
      this.ortho.updateProjectionMatrix()
      this.active = this.ortho
      this.controls.object = this.ortho
      this.controls.enableRotate = false
    }
    this.controls.target.copy(target)
    this.controls.update()
    this.invalidate()
  }

  /** Points the camera at an object so it fills the view. Also sizes the grid to it. */
  frame(obj: THREE.Object3D, dir = new THREE.Vector3(1, 0.7, 1.3)): THREE.Box3 {
    const box = new THREE.Box3().setFromObject(obj)
    if (box.isEmpty()) return box
    const size = box.getSize(new THREE.Vector3())
    const center = box.getCenter(new THREE.Vector3())
    const radius = Math.max(size.x, size.y, size.z, 0.001) * 0.75
    const dist = radius / Math.sin((this.camera.fov * Math.PI) / 360)
    this.camera.near = Math.max(0.001, dist / 1000)
    this.camera.far = dist * 100
    this.camera.updateProjectionMatrix()
    this.camera.position.copy(center).add(dir.normalize().multiplyScalar(dist))
    this.controls.target.copy(center)
    this.controls.update()
    const step = Math.pow(10, Math.floor(Math.log10(Math.max(size.x, size.z, 0.01))))
    this.grid.scale.setScalar(Math.max(step, 0.01) * 2)
    this.grid.position.set(center.x, box.min.y, center.z)
    this.invalidate()
    return box
  }

  /** Renders one frame now and returns a PNG of the canvas. */
  snapshot(maxW = 480): HTMLCanvasElement {
    this.renderer.render(this.scene, this.active)
    const src = this.renderer.domElement
    const k = Math.min(1, maxW / src.width)
    const c = document.createElement('canvas')
    c.width = Math.round(src.width * k)
    c.height = Math.round(src.height * k)
    c.getContext('2d')!.drawImage(src, 0, 0, c.width, c.height)
    return c
  }

  dispose(): void {
    this.disposed = true
    cancelAnimationFrame(this.raf)
    this.ro.disconnect()
    this.controls.dispose()
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh
      m.geometry?.dispose?.()
      const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : []
      for (const mat of mats) mat.dispose()
    })
    this.renderer.dispose()
    this.renderer.forceContextLoss()
    this.renderer.domElement.remove()
  }
}

const fallback = (): THREE.Material => new THREE.MeshStandardMaterial({ color: 0xb8c0c8, roughness: 0.75, metalness: 0.05 })

/** Loads a model file (by URL and extension) into an Object3D. */
export async function loadModel(url: string, ext: string): Promise<THREE.Object3D> {
  const e = ext.toLowerCase()
  if (e === 'glb' || e === 'gltf') {
    const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js')
    const g = await new GLTFLoader().loadAsync(url)
    return g.scene
  }
  if (e === 'obj') {
    const { OBJLoader } = await import('three/examples/jsm/loaders/OBJLoader.js')
    const o = await new OBJLoader().loadAsync(url)
    o.traverse((c) => {
      const m = c as THREE.Mesh
      if (m.isMesh) m.material = fallback()
    })
    return o
  }
  if (e === 'fbx') {
    const { FBXLoader } = await import('three/examples/jsm/loaders/FBXLoader.js')
    return new FBXLoader().loadAsync(url)
  }
  if (e === 'stl') {
    const { STLLoader } = await import('three/examples/jsm/loaders/STLLoader.js')
    const geo = await new STLLoader().loadAsync(url)
    geo.computeVertexNormals()
    const mesh = new THREE.Mesh(geo, fallback())
    mesh.rotation.x = -Math.PI / 2
    return mesh
  }
  throw new Error(`Unsupported model format: .${ext}`)
}

export function setWireframe(obj: THREE.Object3D, on: boolean): void {
  obj.traverse((c) => {
    const m = c as THREE.Mesh
    if (!m.isMesh) return
    const mats = Array.isArray(m.material) ? m.material : [m.material]
    for (const mat of mats) if ('wireframe' in mat) (mat as THREE.MeshStandardMaterial).wireframe = on
  })
}

export function formatDims(box: THREE.Box3): string {
  if (box.isEmpty()) return ''
  const s = box.getSize(new THREE.Vector3())
  const f = (v: number): string => (v >= 100 ? v.toFixed(0) : v >= 10 ? v.toFixed(1) : v.toFixed(2))
  return `${f(s.x)} × ${f(s.y)} × ${f(s.z)}`
}

export function countTriangles(obj: THREE.Object3D): number {
  let n = 0
  obj.traverse((c) => {
    const m = c as THREE.Mesh
    if (!m.isMesh || !m.geometry) return
    const g = m.geometry as THREE.BufferGeometry
    n += g.index ? g.index.count / 3 : (g.attributes.position?.count ?? 0) / 3
  })
  return Math.round(n)
}
