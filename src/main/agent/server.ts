import http from 'http'
import { app } from 'electron'
import { randomBytes, timingSafeEqual } from 'crypto'
import { promises as fsp } from 'fs'
import { join } from 'path'
import { clientLabel, handleMcp, toolsFileOf, type McpHost } from '../../shared/agent/mcpProtocol'
import type { CallMeta } from './bridge'
import { writeAtomic } from '../workspace/fsAtomic'

export const DEFAULT_PORT = 47821
const MAX_BODY = 32 * 1024 * 1024

/** What the stdio shim and the Agent panel need to reach this server. Written to userData/agent.json. */
export interface AgentEndpoint {
  port: number
  token: string
  pid: number
  version: string
  /** The command that starts RoadWorks hidden in the tray (exe first). */
  launch: string[]
}

let server: http.Server | null = null
let current: AgentEndpoint | null = null

export function agentFile(): string {
  return join(app.getPath('userData'), 'agent.json')
}

/** RoadWorks' last tools/list (userData/agent-tools.json): lets the stdio shim answer an AI client's session start without starting RoadWorks. */
export function toolsFile(): string {
  return join(app.getPath('userData'), 'agent-tools.json')
}

export function endpoint(): AgentEndpoint | null {
  return current
}

/**
 * Writes what Works Connector (or the old shim) needs to answer initialize and tools/list itself: the exact
 * tools/list result, plus the server name, version and instructions initialize reports. Same shape as the
 * agent-tools.default.json shipped in the build. The tool list is fixed for a build, so it changes only when
 * a new version starts; call this again if that ever changes.
 */
export async function writeToolsFile(host: McpHost<CallMeta>): Promise<void> {
  await writeAtomic(toolsFile(), JSON.stringify(toolsFileOf(host.serverInfo, host.instructions, host.tools({ client: 'Agent' })), null, 1))
}

/** The command line that starts RoadWorks: the exe (plus the app folder in development). */
export function launchCommand(extra: string[] = []): string[] {
  return app.isPackaged ? [process.execPath, ...extra] : [process.execPath, app.getAppPath(), ...extra]
}

async function readToken(): Promise<string | null> {
  try {
    const j = JSON.parse(await fsp.readFile(agentFile(), 'utf8'))
    return typeof j.token === 'string' && j.token.length >= 32 ? j.token : null
  } catch {
    return null
  }
}

function same(a: string, b: string): boolean {
  const x = Buffer.from(a)
  const y = Buffer.from(b)
  return x.length === y.length && timingSafeEqual(x, y)
}

function listen(srv: http.Server, port: number): Promise<number> {
  return new Promise((resolve, reject) => {
    const onErr = (e: Error): void => {
      srv.off('listening', onOk)
      reject(e)
    }
    const onOk = (): void => {
      srv.off('error', onErr)
      resolve((srv.address() as { port: number }).port)
    }
    srv.once('error', onErr)
    srv.once('listening', onOk)
    srv.listen(port, '127.0.0.1')
  })
}

function readBody(req: http.IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let n = 0
    req.on('data', (c: Buffer) => {
      n += c.length
      if (n > MAX_BODY) {
        reject(new Error('too large'))
        req.destroy()
      } else chunks.push(c)
    })
    req.on('end', () => resolve(Buffer.concat(chunks)))
    req.on('error', reject)
  })
}

/**
 * Starts the local MCP server (loopback only, bearer token). Requests from browsers (an Origin
 * header) and for other host names are refused, which blocks DNS-rebinding pages. `ready` says whether RoadWorks can
 * take tool calls yet: until then /health answers 503, which Works Connector and the old bridge treat as busy and
 * wait out (agent.json is written as soon as the server listens).
 */
export async function startAgentServer(host: McpHost<CallMeta>, preferredPort = DEFAULT_PORT, ready: () => boolean = () => true): Promise<AgentEndpoint> {
  if (current) return current
  const token = (await readToken()) ?? randomBytes(32).toString('base64url')
  let port = 0
  const srv = http.createServer(async (req, res) => {
    const send = (status: number, body?: unknown, headers: Record<string, string> = {}): void => {
      res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers })
      res.end(body === undefined ? '' : JSON.stringify(body))
    }
    const hostHeader = (req.headers.host ?? '').toLowerCase()
    if (hostHeader !== `127.0.0.1:${port}` && hostHeader !== `localhost:${port}`) return send(403, { error: 'bad host' })
    if (req.headers.origin) return send(403, { error: 'browsers may not call RoadWorks' })
    const url = (req.url ?? '/').split('?')[0]
    if (url === '/health') {
      const ok = ready()
      return send(ok ? 200 : 503, { ok, ready: ok, app: 'roadworks', version: app.getVersion() })
    }
    if (url !== '/mcp') return send(404, { error: 'not found' })
    const auth = String(req.headers.authorization ?? '')
    if (!auth.startsWith('Bearer ') || !same(auth.slice(7).trim(), token)) return send(401, { error: 'missing or wrong token' })
    if (req.method !== 'POST') return send(405, { error: 'POST only' }, { Allow: 'POST' })
    let payload: unknown
    try {
      payload = JSON.parse((await readBody(req)).toString('utf8'))
    } catch {
      return send(400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } })
    }
    // Stateless: every POST stands alone (no session id, no initialize needed first), so Works Connector can answer
    // initialize itself while RoadWorks is closed and send tools/call here first. It names the AI app in X-Works-Client
    // (clientInfo.name); the old bridge sends a ready label in X-RoadWorks-Client.
    const works = req.headers['x-works-client']
    const meta: CallMeta = {
      client: typeof works === 'string' && works.trim() ? clientLabel(works) : String(req.headers['x-roadworks-client'] ?? '').slice(0, 60) || 'Agent',
      runId: typeof req.headers['x-roadworks-run'] === 'string' ? req.headers['x-roadworks-run'].slice(0, 60) : undefined
    }
    const r = await handleMcp(payload, host, meta)
    if (r.body === null) {
      res.writeHead(202)
      res.end()
    } else send(r.status, r.body)
  })
  try {
    port = await listen(srv, preferredPort)
  } catch {
    port = await listen(srv, 0)
  }
  server = srv
  current = { port, token, pid: process.pid, version: app.getVersion(), launch: launchCommand(['--hidden']) }
  await writeAtomic(agentFile(), JSON.stringify(current, null, 2))
  await writeToolsFile(host).catch((e) => console.error('agent tool list not saved', e))
  return current
}

export async function stopAgentServer(): Promise<void> {
  const s = server
  server = null
  current = null
  if (s) await new Promise<void>((r) => s.close(() => r()))
}
