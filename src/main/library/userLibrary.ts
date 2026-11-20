import { app, nativeImage } from 'electron'
import { createHash } from 'crypto'
import { promises as fsp } from 'fs'
import { basename, dirname, extname, join, relative, sep } from 'path'
import type { LibraryItem, LibraryPatch, LibraryTarget } from '../../shared/api'
import { autoTags } from '../../shared/library/autotag'
import { newId } from '../../shared/ids'
import { nowIso } from '../../shared/model'
import { state } from '../state'
import { writeAtomic } from '../workspace/fsAtomic'

const IMPORT_EXTS = new Set(['png', 'svg', 'jpg', 'jpeg', 'webp', 'gif'])
const FILE_RE = /^[0-9a-f]{64}\.[a-z0-9]{1,8}$/

function extOf(name: string): string {
  return extname(name).replace(/^\./, '').toLowerCase()
}

async function exists(p: string): Promise<boolean> {
  try {
    await fsp.access(p)
    return true
  } catch {
    return false
  }
}

function hash(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex')
}

function parseSvgSize(text: string): { w: number; h: number } {
  const vb = /viewBox\s*=\s*["']([-\d.eE\s,]+)["']/.exec(text)
  if (vb) {
    const parts = vb[1].trim().split(/[\s,]+/).map(Number)
    if (parts.length === 4 && parts.every((n) => Number.isFinite(n))) return { w: parts[2], h: parts[3] }
  }
  const w = /width\s*=\s*["']([\d.]+)/.exec(text)
  const h = /height\s*=\s*["']([\d.]+)/.exec(text)
  return { w: w ? parseFloat(w[1]) || 0 : 0, h: h ? parseFloat(h[1]) || 0 : 0 }
}

interface Analysis {
  w: number
  h: number
  colorCount: number
  hasAlpha: boolean
  dominantRgb: [number, number, number] | null
}

/** Counts colours, transparency and the dominant hue from a ≤64 px bitmap. */
function analyzeBitmap(bmp: Buffer): { colorCount: number; hasAlpha: boolean; dominantRgb: [number, number, number] | null } {
  const counts = new Map<string, number>()
  let hasAlpha = false
  let dominant: [number, number, number] | null = null
  let dominantCount = 0
  for (let i = 0; i + 3 < bmp.length; i += 4) {
    // nativeImage.toBitmap() is BGRA.
    const b = bmp[i]
    const g = bmp[i + 1]
    const r = bmp[i + 2]
    const a = bmp[i + 3]
    if (a < 255) hasAlpha = true
    if (a === 0) continue
    const key = `${r},${g},${b}`
    const n = (counts.get(key) ?? 0) + 1
    counts.set(key, n)
    if (n > dominantCount) {
      dominantCount = n
      dominant = [r, g, b]
    }
  }
  return { colorCount: counts.size, hasAlpha, dominantRgb: dominant }
}

export class UserLibrary {
  private items = new Map<LibraryTarget, LibraryItem[]>()

  root(target: LibraryTarget): string {
    if (target === 'mine') return join(app.getPath('userData'), 'library')
    if (target === 'workspace') {
      if (!state.store) throw new Error('No workspace is open')
      return join(state.store.root, 'library')
    }
    throw new Error('Unknown library target')
  }

  filesDir(target: LibraryTarget): string {
    return join(this.root(target), 'files')
  }

  /** Resolves a `pb-lib://` URL path (`<sha>.<ext>`) to a file inside the target's files dir. */
  filePath(target: LibraryTarget, file: string): string {
    if (typeof file !== 'string' || !FILE_RE.test(file)) throw new Error('Invalid library file')
    return join(this.filesDir(target), file)
  }

  fileUrl(target: LibraryTarget, file: string): string {
    this.filePath(target, file) // validate the format
    return `pb-lib://${target}/${file}`
  }

  private async load(target: LibraryTarget): Promise<LibraryItem[]> {
    const hit = this.items.get(target)
    if (hit) return hit
    let list: LibraryItem[] = []
    try {
      const raw = JSON.parse(await fsp.readFile(join(this.root(target), 'index.json'), 'utf8'))
      if (Array.isArray(raw)) list = raw.filter((x) => x && typeof x.id === 'string' && typeof x.file === 'string')
    } catch {
      list = []
    }
    this.items.set(target, list)
    return list
  }

  private async save(target: LibraryTarget): Promise<void> {
    const root = this.root(target)
    await fsp.mkdir(root, { recursive: true })
    await writeAtomic(join(root, 'index.json'), JSON.stringify(this.items.get(target) ?? [], null, 2))
  }

  private analyze(bytes: Uint8Array, ext: string, srcPath: string | null): Analysis {
    if (ext === 'svg') {
      const { w, h } = parseSvgSize(Buffer.from(bytes).toString('utf8'))
      return { w, h, colorCount: 0, hasAlpha: false, dominantRgb: null }
    }
    let img = srcPath ? nativeImage.createFromPath(srcPath) : nativeImage.createFromBuffer(Buffer.from(bytes))
    if (img.isEmpty() && srcPath) img = nativeImage.createFromBuffer(Buffer.from(bytes))
    const s = img.getSize()
    if (s.width === 0 || s.height === 0) return { w: 0, h: 0, colorCount: 0, hasAlpha: false, dominantRgb: null }
    const k = Math.min(64 / s.width, 64 / s.height, 1)
    const small = s.width > 64 || s.height > 64 ? img.resize({ width: Math.max(1, Math.round(s.width * k)), height: Math.max(1, Math.round(s.height * k)) }) : img
    const color = analyzeBitmap(small.toBitmap())
    return { w: s.width, h: s.height, ...color }
  }

  private async addItem(
    name: string,
    bytes: Uint8Array,
    target: LibraryTarget,
    collection: string,
    folders: string[],
    source: string,
    srcPath: string | null
  ): Promise<LibraryItem> {
    const ext = extOf(name) || 'bin'
    const file = `${hash(bytes)}.${ext}`
    const filesDir = this.filesDir(target)
    await fsp.mkdir(filesDir, { recursive: true })
    const dest = join(filesDir, file)
    if (!(await exists(dest))) await writeAtomic(dest, bytes)

    const list = await this.load(target)
    const existing = list.find((i) => i.file === file && i.collection === collection)
    if (existing) return existing

    const a = this.analyze(bytes, ext, srcPath)
    const { tags, pixel } = autoTags({
      fileName: name,
      folders,
      w: a.w,
      h: a.h,
      colorCount: a.colorCount,
      hasAlpha: a.hasAlpha,
      dominantRgb: a.dominantRgb
    })
    const item: LibraryItem = {
      id: newId(),
      name,
      kind: ext === 'svg' ? 'svg' : 'raster',
      file,
      tags,
      collection,
      w: a.w,
      h: a.h,
      pixel,
      colorizable: ext === 'svg',
      uses: 0,
      createdAt: nowIso(),
      source
    }
    list.push(item)
    await this.save(target)
    return item
  }

  async list(target: LibraryTarget): Promise<LibraryItem[]> {
    return this.load(target)
  }

  async importBytes(name: string, bytes: Uint8Array, target: LibraryTarget, collection?: string): Promise<LibraryItem> {
    return this.addItem(name, new Uint8Array(bytes), target, collection ?? 'Imported', [], 'saved', null)
  }

  private async walk(dir: string): Promise<string[]> {
    const out: string[] = []
    let entries: import('fs').Dirent[]
    try {
      entries = await fsp.readdir(dir, { withFileTypes: true })
    } catch {
      return out
    }
    for (const e of entries) {
      const p = join(dir, e.name)
      if (e.isDirectory()) out.push(...(await this.walk(p)))
      else if (e.isFile() && IMPORT_EXTS.has(extOf(e.name))) out.push(p)
    }
    return out
  }

  async importPaths(paths: string[], target: LibraryTarget): Promise<LibraryItem[]> {
    const items: LibraryItem[] = []
    for (const p of paths) {
      const st = await fsp.stat(p).catch(() => null)
      if (!st) continue
      if (st.isFile()) {
        if (!IMPORT_EXTS.has(extOf(p))) continue
        const bytes = new Uint8Array(await fsp.readFile(p))
        items.push(await this.addItem(basename(p), bytes, target, 'Imported', [], p, p))
      } else if (st.isDirectory()) {
        const collection = basename(p)
        for (const f of await this.walk(p)) {
          const rel = relative(p, dirname(f))
          const folders = rel === '' ? [] : rel.split(sep).filter(Boolean)
          const bytes = new Uint8Array(await fsp.readFile(f))
          items.push(await this.addItem(basename(f), bytes, target, collection, folders, f, f))
        }
      }
    }
    return items
  }

  async update(target: LibraryTarget, id: string, patch: LibraryPatch): Promise<void> {
    const list = await this.load(target)
    const item = list.find((i) => i.id === id)
    if (!item) throw new Error('Item not found')
    if (patch.name !== undefined) item.name = patch.name
    if (patch.collection !== undefined) item.collection = patch.collection
    if (patch.tags !== undefined) item.tags = patch.tags.map((t) => t.trim()).filter(Boolean)
    await this.save(target)
  }

  async remove(target: LibraryTarget, id: string): Promise<void> {
    const list = await this.load(target)
    const item = list.find((i) => i.id === id)
    if (!item) return
    const file = item.file
    const filtered = list.filter((i) => i.id !== id)
    this.items.set(target, filtered)
    await this.save(target)
    // Delete the file only if no other item (in either store) still uses it.
    let other: LibraryItem[] = []
    try {
      other = await this.load(target === 'mine' ? 'workspace' : 'mine')
    } catch {
      other = []
    }
    if (!filtered.some((i) => i.file === file) && !other.some((i) => i.file === file)) {
      await fsp.rm(this.filePath(target, file), { force: true }).catch(() => {})
    }
  }

  async bump(target: LibraryTarget, id: string): Promise<void> {
    const list = await this.load(target)
    const item = list.find((i) => i.id === id)
    if (item) {
      item.uses += 1
      await this.save(target)
    }
  }
}

export const userLibrary = new UserLibrary()
