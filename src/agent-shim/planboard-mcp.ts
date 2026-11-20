/**
 * RoadWorks' MCP stdio shim. MCP clients (Claude Code, Codex, Claude Desktop, Cursor) start it as
 *   <RoadWorks.exe> <resources>/mcp/roadworks-mcp.cjs   with ELECTRON_RUN_AS_NODE=1
 * so no Node install is needed. It relays newline-delimited JSON-RPC from stdin to the running
 * app's local MCP server and writes the answers to stdout. Logs go to stderr; stdout carries only protocol.
 *
 * Clients start the shim and handshake (initialize, tools/list) at the start of every session, so
 * while RoadWorks isn't running the shim answers those itself from userData/agent-tools.json (what
 * RoadWorks last listed). Only real use (tools/call, or anything else it can't answer) starts
 * RoadWorks hidden in the tray, waits up to 20 s, and relays. Without agent-tools.json every
 * message starts RoadWorks, as before. A busy RoadWorks (agent.json's pid still running, /health
 * slow) is waited for, never started again.
 *
 * Installed through BaseWorks, AI apps use Works Connector instead (BaseWorks connects them); this
 * bridge stays for development and source runs, and for the Agent panel's own runs.
 *
 * Environment (in Settings > Agents' copy-paste setup and the Agent panel's runs):
 *   ROADWORKS_AGENT_FILE  path of userData/agent.json ({ port, token, launch }); agent-tools.json sits beside it
 *   ROADWORKS_LAUNCH      JSON array: the command that starts RoadWorks hidden (fallback for agent.json's)
 */
import http from 'node:http'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { spawn } from 'node:child_process'
import { PROTOCOL_VERSIONS, clientLabel } from '../shared/agent/mcpProtocol'

interface Endpoint {
  port: number
  token: string
  /** The running RoadWorks' process id. */
  pid?: number
  launch?: string[]
}

const log = (...a: unknown[]): void => {
  process.stderr.write('[roadworks-mcp] ' + a.map(String).join(' ') + '\n')
}

function readEndpoint(): Endpoint | null {
  const file = process.env.ROADWORKS_AGENT_FILE
  if (!file) return null
  try {
    const j = JSON.parse(readFileSync(file, 'utf8'))
    return typeof j.port === 'number' && typeof j.token === 'string' ? j : null
  } catch {
    return null
  }
}

function request(port: number, path: string, method: string, headers: Record<string, string>, body?: string, timeoutMs = 130_000): Promise<{ status: number; text: string }> {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path, method, headers: { ...headers, ...(body ? { 'Content-Length': Buffer.byteLength(body) } : {}) }, timeout: timeoutMs }, (res) => {
      const chunks: Buffer[] = []
      res.on('data', (c: Buffer) => chunks.push(c))
      res.on('end', () => resolve({ status: res.statusCode ?? 0, text: Buffer.concat(chunks).toString('utf8') }))
    })
    req.on('timeout', () => req.destroy(new Error('timed out')))
    req.on('error', reject)
    if (body) req.write(body)
    req.end()
  })
}

async function alive(e: Endpoint | null, timeoutMs = 2000): Promise<boolean> {
  if (!e) return false
  try {
    const r = await request(e.port, '/health', 'GET', { Host: `127.0.0.1:${e.port}` }, undefined, timeoutMs)
    return r.status === 200 && r.text.includes('roadworks')
  } catch {
    return false
  }
}

/** Whether a process with this id is running (agent.json's pid: RoadWorks' own). */
function running(pid: unknown): boolean {
  if (typeof pid !== 'number' || !Number.isInteger(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
    return true
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EPERM'
  }
}

/** How long a busy RoadWorks (its process running, /health slow) gets before the call fails. */
const BUSY_WAIT_MS = 30_000

let starting: Promise<Endpoint> | null = null

/** The running app's endpoint, starting RoadWorks (hidden) when it isn't running. */
function ensureApp(): Promise<Endpoint> {
  if (starting) return starting
  starting = (async () => {
    const e0 = readEndpoint()
    if (await alive(e0)) return e0!
    // A busy RoadWorks answers /health late, but its process is still there: wait for it, never start another.
    if (running(e0?.pid)) {
      log('RoadWorks is running but busy; waiting for it')
      const until = Date.now() + BUSY_WAIT_MS
      let e = e0
      while (e && running(e.pid)) {
        if (await alive(e, 10_000)) return e
        if (Date.now() >= until) throw new Error('RoadWorks is running but not answering. Try again in a moment.')
        await new Promise((r) => setTimeout(r, 500))
        e = readEndpoint()
      }
      // It closed while we waited: start it below.
    }
    let launch: string[] = []
    try {
      launch = JSON.parse(process.env.ROADWORKS_LAUNCH || '[]')
    } catch {
      launch = []
    }
    if (!launch.length && e0?.launch?.length) launch = e0.launch
    if (!launch.length) throw new Error('RoadWorks is not running, and the shim does not know how to start it. Open RoadWorks.')
    log('starting RoadWorks:', launch.join(' '))
    const env = { ...process.env }
    delete env.ELECTRON_RUN_AS_NODE
    const child = spawn(launch[0], launch.slice(1), { detached: true, stdio: 'ignore', env, windowsHide: false })
    child.unref()
    const until = Date.now() + 20_000
    while (Date.now() < until) {
      await new Promise((r) => setTimeout(r, 400))
      const e = readEndpoint()
      if (e && (await alive(e))) return e
    }
    throw new Error('RoadWorks did not start within 20 seconds.')
  })().finally(() => {
    starting = null
  })
  return starting
}


/** What RoadWorks last listed (userData/agent-tools.json, written when its agent server starts). */
export interface ToolsFile {
  version: string
  name?: string
  instructions?: string
  tools: unknown[]
}

export function readToolsFile(): ToolsFile | null {
  const file = process.env.ROADWORKS_AGENT_FILE
  if (!file) return null
  try {
    const j = JSON.parse(readFileSync(join(dirname(file), 'agent-tools.json'), 'utf8'))
    return typeof j?.version === 'string' && Array.isArray(j.tools) ? j : null
  } catch {
    return null
  }
}

type Rpc = { jsonrpc?: unknown; id?: unknown; method?: unknown; params?: { protocolVersion?: unknown; clientInfo?: { name?: string } } }

/**
 * The shim's own answer while RoadWorks isn't running, the same one RoadWorks gives: a response,
 * null for a notification (nothing to send), or undefined when only RoadWorks can answer
 * (tools/call, batches, anything unknown, or no agent-tools.json).
 */
export function localAnswer(msg: unknown, saved: ToolsFile | null): Record<string, unknown> | null | undefined {
  if (!saved || typeof msg !== 'object' || msg === null || Array.isArray(msg)) return undefined
  const m = msg as Rpc
  if (m.jsonrpc !== '2.0' || typeof m.method !== 'string') return undefined
  if (!('id' in m)) return m.method.startsWith('notifications/') ? null : undefined
  const ok = (result: unknown): Record<string, unknown> => ({ jsonrpc: '2.0', id: m.id, result })
  switch (m.method) {
    case 'initialize': {
      const asked = typeof m.params?.protocolVersion === 'string' ? m.params.protocolVersion : ''
      return ok({
        protocolVersion: PROTOCOL_VERSIONS.includes(asked) ? asked : PROTOCOL_VERSIONS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: saved.name ?? 'roadworks', version: saved.version },
        ...(typeof saved.instructions === 'string' ? { instructions: saved.instructions } : {})
      })
    }
    case 'ping':
      return ok({})
    case 'tools/list':
      return ok({ tools: saved.tools })
    // RoadWorks offers no resources or prompts; some clients ask anyway.
    case 'resources/list':
      return ok({ resources: [] })
    case 'resources/templates/list':
      return ok({ resourceTemplates: [] })
    case 'prompts/list':
      return ok({ prompts: [] })
    default:
      return undefined
  }
}

let client = process.env.ROADWORKS_CLIENT || 'Agent'

export async function forward(line: string, out: (s: string) => void = (s) => void process.stdout.write(s)): Promise<void> {
  let msg: { id?: unknown; method?: string; params?: { clientInfo?: { name?: string } } }
  try {
    msg = JSON.parse(line)
  } catch {
    out(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }) + '\n')
    return
  }
  if (msg?.method === 'initialize' && !process.env.ROADWORKS_CLIENT) client = clientLabel(msg.params?.clientInfo?.name)
  try {
    const e0 = readEndpoint()
    const up = await alive(e0)
    if (!up) {
      // RoadWorks isn't running: answer the session handshake from its saved tool list; real use starts it.
      const local = localAnswer(msg, readToolsFile())
      if (local !== undefined) {
        if (local) out(JSON.stringify(local) + '\n')
        return
      }
    }
    const e = up ? e0! : await ensureApp()
    const r = await request(e.port, '/mcp', 'POST', {
      Host: `127.0.0.1:${e.port}`,
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      Authorization: `Bearer ${e.token}`,
      'X-RoadWorks-Client': client,
      ...(process.env.ROADWORKS_RUN_ID ? { 'X-RoadWorks-Run': process.env.ROADWORKS_RUN_ID } : {})
    }, line)
    if (r.status === 202 || !r.text) return
    out(r.text.trim() + '\n')
  } catch (err) {
    log('error:', (err as Error).message)
    if (msg && 'id' in msg && msg.id !== undefined) {
      out(JSON.stringify({ jsonrpc: '2.0', id: msg.id, error: { code: -32000, message: (err as Error).message } }) + '\n')
    }
  }
}

function main(): void {
  let buf = ''
  let chain = Promise.resolve()
  process.stdin.setEncoding('utf8')
  process.stdin.on('data', (chunk: string) => {
    buf += chunk
    let i: number
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim()
      buf = buf.slice(i + 1)
      if (line) chain = chain.then(() => forward(line))
    }
  })
  process.stdin.on('end', () => {
    void chain.then(() => process.exit(0))
  })
}

if (!process.env.ROADWORKS_SHIM_TEST) main()
