import { promises as fsp } from 'fs'
import { extname } from 'path'
import { Assets, mimeOf } from './assets'

const SCHEME = /^pb-asset:\/\/(.*)$/i

function assetId(url: string): string | null {
  const m = SCHEME.exec(url)
  if (!m) return null
  const host = m[1].split(/[/?#]/)[0]
  let decoded: string
  try {
    decoded = decodeURIComponent(host)
  } catch {
    return null
  }
  const dot = decoded.indexOf('.')
  const id = dot === -1 ? decoded : decoded.slice(0, dot)
  return /^[0-9a-f]{64}$/.test(id) ? id : null
}

function baseHeaders(mime: string): Headers {
  const headers = new Headers()
  headers.set('Content-Type', mime)
  headers.set('Accept-Ranges', 'bytes')
  headers.set('Access-Control-Allow-Origin', '*')
  headers.set('Cache-Control', 'max-age=31536000, immutable')
  return headers
}

/**
 * Serves a pb-asset:// request. Only the requested byte range is read from disk.
 * Returns 404 for malformed URLs or unknown assets, 416 for unsatisfiable ranges.
 */
export async function serveAsset(assets: Assets, url: string, rangeHeader: string | null): Promise<Response> {
  const id = assetId(url)
  if (!id) return new Response(null, { status: 404 })
  const file = await assets.pathOf(id)
  if (!file) return new Response(null, { status: 404 })

  let total: number
  try {
    total = (await fsp.stat(file)).size
  } catch {
    return new Response(null, { status: 404 })
  }

  const mime = mimeOf(extname(file))
  const headers = baseHeaders(mime)

  let start = 0
  let end = total - 1
  let partial = false
  if (rangeHeader) {
    const m = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim())
    if (m && !(m[1] === '' && m[2] === '')) {
      partial = true
      if (m[1] === '') {
        const suffix = Number(m[2])
        if (!Number.isFinite(suffix) || suffix <= 0) start = total
        else {
          start = Math.max(0, total - suffix)
          end = total - 1
        }
      } else {
        start = Number(m[1])
        end = m[2] === '' ? total - 1 : Math.min(Number(m[2]), total - 1)
      }
      if (!Number.isFinite(start) || !Number.isFinite(end) || start >= total || start > end) {
        const fail = baseHeaders(mime)
        fail.set('Content-Range', `bytes */${total}`)
        return new Response(null, { status: 416, headers: fail })
      }
    }
  }

  if (!partial) {
    const body = await fsp.readFile(file)
    headers.set('Content-Length', String(body.byteLength))
    return new Response(new Uint8Array(body), { status: 200, headers })
  }

  const length = end - start + 1
  const handle = await fsp.open(file, 'r')
  try {
    const buffer = Buffer.alloc(length)
    let offset = 0
    while (offset < length) {
      const { bytesRead } = await handle.read(buffer, offset, length - offset, start + offset)
      if (bytesRead <= 0) break
      offset += bytesRead
    }
    const body = new Uint8Array(offset === length ? buffer : buffer.subarray(0, offset))
    headers.set('Content-Range', `bytes ${start}-${end}/${total}`)
    headers.set('Content-Length', String(body.byteLength))
    return new Response(body, { status: 206, headers })
  } finally {
    await handle.close()
  }
}
