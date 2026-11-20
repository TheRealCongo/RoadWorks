import { createHash } from 'crypto'
import { createReadStream } from 'fs'
import { promises as fsp } from 'fs'
import { basename, dirname, extname, join } from 'path'
import type { AssetInfo } from '../../shared/api'
import { writeAtomic } from './fsAtomic'

const MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  bmp: 'image/bmp',
  ico: 'image/x-icon',
  avif: 'image/avif',
  mp4: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
  mkv: 'video/x-matroska',
  m4v: 'video/x-m4v',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  m4a: 'audio/mp4',
  flac: 'audio/flac',
  aac: 'audio/aac',
  opus: 'audio/opus',
  pdf: 'application/pdf',
  glb: 'model/gltf-binary',
  gltf: 'model/gltf+json',
  obj: 'model/obj',
  fbx: 'model/fbx',
  stl: 'model/stl',
  json: 'application/json',
  txt: 'text/plain',
  md: 'text/markdown',
  csv: 'text/csv',
  zip: 'application/zip'
}

const HEX_ID = /^[0-9a-f]{64}$/

/** Lower-case extension without the dot ('' if none). */
function extOf(name: string): string {
  return extname(name).replace(/^\./, '').toLowerCase()
}

export function mimeOf(ext: string): string {
  return MIME[ext.replace(/^\./, '').toLowerCase()] ?? 'application/octet-stream'
}

async function exists(p: string): Promise<boolean> {
  try {
    await fsp.access(p)
    return true
  } catch {
    return false
  }
}

function hashFile(p: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256')
    const stream = createReadStream(p)
    stream.on('data', (chunk) => hash.update(chunk))
    stream.on('error', reject)
    stream.on('end', () => resolve(hash.digest('hex')))
  })
}

export class Assets {
  private readonly root: string
  private paths = new Map<string, string>()

  constructor(root: string) {
    this.root = root
  }

  private dir(): string {
    return join(this.root, 'assets')
  }

  private dest(id: string, ext: string): string {
    return join(this.dir(), ext ? `${id}.${ext}` : id)
  }

  async importFile(srcPath: string): Promise<AssetInfo> {
    const name = basename(srcPath)
    const ext = extOf(name)
    const id = await hashFile(srcPath)
    const size = (await fsp.stat(srcPath)).size
    const dest = this.dest(id, ext)
    if (!(await exists(dest))) {
      await fsp.mkdir(dirname(dest), { recursive: true })
      const tmp = `${dest}.tmp`
      try {
        await fsp.copyFile(srcPath, tmp)
        await fsp.rename(tmp, dest)
      } catch (e) {
        await fsp.rm(tmp, { force: true }).catch(() => {})
        throw e
      }
    }
    return { id, ext, size, mime: mimeOf(ext), name }
  }

  async importBytes(bytes: Uint8Array, name: string): Promise<AssetInfo> {
    const id = createHash('sha256').update(bytes).digest('hex')
    const ext = extOf(name)
    const dest = this.dest(id, ext)
    if (!(await exists(dest))) await writeAtomic(dest, bytes)
    return { id, ext, size: bytes.byteLength, mime: mimeOf(ext), name }
  }

  async pathOf(id: string): Promise<string | null> {
    if (!HEX_ID.test(id)) return null
    const cached = this.paths.get(id)
    if (cached && (await exists(cached))) return cached
    const dir = this.dir()
    let names: string[]
    try {
      names = await fsp.readdir(dir)
    } catch {
      return null
    }
    const match = names.find((n) => !n.endsWith('.tmp') && (n === id || n.startsWith(`${id}.`)))
    if (!match) return null
    const p = join(dir, match)
    this.paths.set(id, p)
    return p
  }

  async unused(referenced: Set<string>): Promise<string[]> {
    const dir = this.dir()
    let names: string[]
    try {
      names = await fsp.readdir(dir)
    } catch {
      return []
    }
    const out = new Set<string>()
    for (const name of names) {
      if (name.endsWith('.tmp')) continue
      const dot = name.indexOf('.')
      const id = dot === -1 ? name : name.slice(0, dot)
      if (HEX_ID.test(id) && !referenced.has(id)) out.add(id)
    }
    return [...out]
  }
}
