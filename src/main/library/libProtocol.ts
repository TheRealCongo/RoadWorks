import { promises as fsp } from 'fs'
import { extname } from 'path'
import { mimeOf } from '../workspace/assets'
import { userLibrary } from './userLibrary'

const SCHEME = /^pb-lib:\/\/(mine|workspace)\/([0-9a-f]{64}\.[a-z0-9]{1,8})$/i

/** Serves a pb-lib://<mine|workspace>/<sha>.<ext> file. Only files in the two library folders. */
export async function serveLibrary(url: string): Promise<Response> {
  const m = SCHEME.exec(url)
  if (!m) return new Response(null, { status: 404 })
  const target = m[1].toLowerCase() as 'mine' | 'workspace'
  const file = m[2].toLowerCase()

  let path: string
  try {
    path = userLibrary.filePath(target, file)
  } catch {
    return new Response(null, { status: 404 })
  }

  let body: Buffer
  try {
    body = await fsp.readFile(path)
  } catch {
    return new Response(null, { status: 404 })
  }

  const headers = new Headers()
  headers.set('Content-Type', mimeOf(extname(file)))
  headers.set('Access-Control-Allow-Origin', '*')
  headers.set('Cache-Control', 'max-age=31536000, immutable')
  headers.set('Content-Length', String(body.byteLength))
  return new Response(new Uint8Array(body), { status: 200, headers })
}
