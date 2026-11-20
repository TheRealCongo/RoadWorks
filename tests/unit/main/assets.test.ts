import { describe, it, expect } from 'vitest'
import { writeFileSync, readdirSync, mkdirSync } from 'fs'
import { join } from 'path'
import { Assets } from '../../../src/main/workspace/assets'
import { tmpRoot } from './tmp'

describe('Assets', () => {
  it('importBytes stores by sha256 and dedupes', async () => {
    const root = tmpRoot()
    const a = new Assets(root)
    const bytes = new TextEncoder().encode('hello world')
    const i1 = await a.importBytes(bytes, 'Hello World.PNG')
    const i2 = await a.importBytes(bytes, 'other.png')
    expect(i1.id).toBe('b94d27b9934d3e08a52e52d7da7dabfac484efe37a5380ee9088f7ace2efcde9')
    expect(i1.ext).toBe('png')
    expect(i1.mime).toBe('image/png')
    expect(i1.size).toBe(11)
    expect(i1.name).toBe('Hello World.PNG')
    expect(i2.id).toBe(i1.id)
    expect(readdirSync(join(root, 'assets'))).toEqual([i1.id + '.png'])
  })

  it('importFile copies a file from disk (path with spaces and unicode)', async () => {
    const root = tmpRoot()
    const src = join(root, 'my file Ω.pdf')
    writeFileSync(src, Buffer.alloc(2048, 7))
    const a = new Assets(root)
    const info = await a.importFile(src)
    expect(info.ext).toBe('pdf')
    expect(info.mime).toBe('application/pdf')
    expect(info.size).toBe(2048)
    expect(await a.pathOf(info.id)).toBe(join(root, 'assets', info.id + '.pdf'))
  })

  it('a 20 MB file is stored once', async () => {
    const root = tmpRoot()
    const a = new Assets(root)
    const big = new Uint8Array(20 * 1024 * 1024)
    big[123] = 9
    const i = await a.importBytes(big, 'big.png')
    expect(i.size).toBe(big.length)
    expect(readdirSync(join(root, 'assets'))).toHaveLength(1)
  })

  it('pathOf returns null for unknown or malformed ids', async () => {
    const a = new Assets(tmpRoot())
    expect(await a.pathOf('0'.repeat(64))).toBeNull()
    expect(await a.pathOf('../workspace')).toBeNull()
  })

  it('a file still being staged (.tmp) is not an asset yet', async () => {
    const root = tmpRoot()
    const a = new Assets(root)
    const id = 'ab'.repeat(32)
    mkdirSync(join(root, 'assets'), { recursive: true })
    writeFileSync(join(root, 'assets', `${id}.png.tmp`), 'half written')
    expect(await a.pathOf(id)).toBeNull()
    expect(await a.unused(new Set())).toEqual([])
    writeFileSync(join(root, 'assets', `${id}.png`), 'done')
    expect(await a.pathOf(id)).toBe(join(root, 'assets', `${id}.png`))
    expect(await a.unused(new Set())).toEqual([id])
  })

  it('unused lists asset ids not referenced', async () => {
    const a = new Assets(tmpRoot())
    const x = await a.importBytes(new Uint8Array([1]), 'x.bin')
    const y = await a.importBytes(new Uint8Array([2]), 'y.bin')
    expect(await a.unused(new Set([x.id]))).toEqual([y.id])
  })
})
