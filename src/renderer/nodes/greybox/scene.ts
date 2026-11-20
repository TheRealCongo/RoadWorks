import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

export type Prim = 'box' | 'wedge' | 'cylinder' | 'stairs' | 'plane' | 'sphere'

/** One block-out object. Sizes are in metres; pos is the centre of the object's base. */
export interface GBObject {
  id: string
  name: string
  prim: Prim
  pos: [number, number, number]
  /** Euler rotation in degrees (XYZ). */
  rot: [number, number, number]
  /** Width (x), height (y), depth (z) in metres. */
  size: [number, number, number]
  color: string
  steps?: number
}

export interface GreyboxData {
  title: string
  objects: GBObject[]
  snap: number
  showFigure: boolean
  thumb?: import('@shared/api').AssetInfo
}

export const PRIM_LABEL: Record<Prim, string> = { box: 'Box', wedge: 'Ramp', cylinder: 'Cylinder', stairs: 'Stairs', plane: 'Floor', sphere: 'Sphere' }
export const PRIM_SIZE: Record<Prim, [number, number, number]> = {
  box: [2, 2, 2],
  wedge: [2, 1, 4],
  cylinder: [1, 3, 1],
  stairs: [1.5, 2.5, 4],
  plane: [8, 0.1, 8],
  sphere: [2, 2, 2]
}
export const GB_COLORS = ['#9aa3ad', '#c9cdd2', '#6b7480', '#d9a441', '#c8553d', '#4f8fba', '#5f9e6e', '#8e6bbf']

/** Unit-sized geometry (1 x 1 x 1) with its base on y = 0. */
export function unitGeometry(prim: Prim, steps = 8): THREE.BufferGeometry {
  switch (prim) {
    case 'box':
    case 'plane':
      return new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0)
    case 'cylinder':
      return new THREE.CylinderGeometry(0.5, 0.5, 1, 32).translate(0, 0.5, 0)
    case 'sphere':
      return new THREE.SphereGeometry(0.5, 32, 16).translate(0, 0.5, 0)
    case 'wedge': {
      // Ramp rising from z = +0.5 (height 0) to z = -0.5 (height 1).
      const shape = new THREE.Shape()
      shape.moveTo(-0.5, 0)
      shape.lineTo(0.5, 0)
      shape.lineTo(-0.5, 1)
      shape.closePath()
      const g = new THREE.ExtrudeGeometry(shape, { depth: 1, bevelEnabled: false })
      // Shape is in the XY plane (x = depth axis here), extruded along z: rotate so slope runs along z.
      g.rotateY(Math.PI / 2)
      g.translate(-0.5, 0, 0)
      g.computeBoundingBox()
      const bb = g.boundingBox!
      g.translate(-(bb.min.x + bb.max.x) / 2, -bb.min.y, -(bb.min.z + bb.max.z) / 2)
      return g.toNonIndexed()
    }
    case 'stairs': {
      const n = Math.max(1, Math.min(64, Math.round(steps)))
      const parts: THREE.BufferGeometry[] = []
      for (let i = 0; i < n; i++) {
        const h = (i + 1) / n
        const b = new THREE.BoxGeometry(1, h, 1 / n)
        b.translate(0, h / 2, 0.5 - (i + 0.5) / n)
        parts.push(b.toNonIndexed())
      }
      return mergeGeometries(parts)!
    }
  }
}

const geoCache = new Map<string, THREE.BufferGeometry>()
function cachedGeometry(prim: Prim, steps?: number): THREE.BufferGeometry {
  const key = prim + ':' + (prim === 'stairs' ? steps ?? 8 : '')
  let g = geoCache.get(key)
  if (!g) {
    g = unitGeometry(prim, steps)
    g.computeVertexNormals()
    geoCache.set(key, g)
  }
  return g
}

const DEG = Math.PI / 180

export function buildMesh(o: GBObject): THREE.Mesh {
  const mat = new THREE.MeshStandardMaterial({ color: o.color, roughness: 0.85, metalness: 0.02, flatShading: o.prim !== 'sphere' && o.prim !== 'cylinder' })
  const m = new THREE.Mesh(cachedGeometry(o.prim, o.steps), mat)
  m.name = o.name || PRIM_LABEL[o.prim]
  m.userData.gbId = o.id
  applyTransform(m, o)
  return m
}

export function applyTransform(m: THREE.Mesh, o: GBObject): void {
  m.position.set(o.pos[0], o.pos[1], o.pos[2])
  m.rotation.set(o.rot[0] * DEG, o.rot[1] * DEG, o.rot[2] * DEG)
  m.scale.set(Math.max(0.01, o.size[0]), Math.max(0.01, o.size[1]), Math.max(0.01, o.size[2]))
  ;(m.material as THREE.MeshStandardMaterial).color.set(o.color)
}

export function readTransform(m: THREE.Object3D): Pick<GBObject, 'pos' | 'rot' | 'size'> {
  const r = (v: number): number => Math.round(v * 1000) / 1000
  return {
    pos: [r(m.position.x), r(m.position.y), r(m.position.z)],
    rot: [r(m.rotation.x / DEG), r(m.rotation.y / DEG), r(m.rotation.z / DEG)],
    size: [r(m.scale.x), r(m.scale.y), r(m.scale.z)]
  }
}

/** A 1.8 m tall reference person (capsule), not exported. */
export function humanFigure(): THREE.Group {
  const g = new THREE.Group()
  const mat = new THREE.MeshStandardMaterial({ color: '#f2c14e', roughness: 0.6 })
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.22, 1.1, 6, 16), mat)
  body.position.y = 0.22 + 0.55
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.13, 16, 12), mat)
  head.position.y = 1.8 - 0.13
  g.add(body, head)
  g.name = 'Reference figure (1.8 m)'
  g.userData.helper = true
  return g
}

/** Builds an export scene of just the block-out meshes. */
export function exportScene(objects: GBObject[]): THREE.Scene {
  const s = new THREE.Scene()
  for (const o of objects) s.add(buildMesh(o))
  return s
}

export async function toGlb(objects: GBObject[]): Promise<Uint8Array> {
  const { GLTFExporter } = await import('three/examples/jsm/exporters/GLTFExporter.js')
  const res = await new GLTFExporter().parseAsync(exportScene(objects), { binary: true })
  return new Uint8Array(res as ArrayBuffer)
}

export async function toObj(objects: GBObject[]): Promise<string> {
  const { OBJExporter } = await import('three/examples/jsm/exporters/OBJExporter.js')
  const scene = exportScene(objects)
  scene.updateMatrixWorld(true)
  return new OBJExporter().parse(scene)
}

export function sceneBounds(objects: GBObject[]): THREE.Box3 {
  const box = new THREE.Box3()
  const s = exportScene(objects)
  s.updateMatrixWorld(true)
  for (const c of s.children) box.expandByObject(c)
  return box
}
