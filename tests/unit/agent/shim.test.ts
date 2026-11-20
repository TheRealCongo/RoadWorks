import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from 'vitest'
import http from 'http'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import type { McpHost } from '../../../src/shared/agent/mcpProtocol'
import { handleMcp } from '../../../src/shared/agent/mcpProtocol'
import type { CallMeta } from '../../../src/main/agent/bridge'
import type { ToolDef } from '../../../src/shared/agent/tools'

// A temp userData (never the real profile). The shim is imported later, with main() switched off.
const userData = mkdtempSync(join(tmpdir(), 'pb-shim-ud-'))
process.env.ROADWORKS_SHIM_TEST = '1'

vi.mock('electron', () => ({
  app: { getPath: () => userData, getVersion: () => '9.9.9', isPackaged: false, getAppPath: () => 'C:\\fake\\app' }
}))

// "Starting RoadWorks" = restarting the in-process agent server; no process is spawned.
const spawned: string[][] = []
vi.mock('node:child_process', () => ({
  spawn: (cmd: string, args: string[]) => {
    spawned.push([cmd, ...args])
    void server.startAgentServer(host, 0)
    return { unref() {} }
  }
}))

const TOOLS: ToolDef[] = [
  { name: 'get_context', title: 'Get context', description: 'Reads the board.', inputSchema: { type: 'object', properties: {} }, write: false, hub: true },
  { name: 'add_nodes', title: 'Add nodes', description: 'Adds nodes.', inputSchema: { type: 'object', properties: { nodes: { type: 'array' } } }, write: true, hub: true }
]
const calls: string[] = []
const host: McpHost<CallMeta> = {
  serverInfo: { name: 'roadworks', version: '9.9.9' },
  instructions: 'Use RoadWorks tools.',
  tools: () => TOOLS,
  async call(name) {
    calls.push(name)
    return { content: [{ type: 'text', text: `ran ${name}` }] }
  }
}

let server: typeof import('../../../src/main/agent/server')
let shim: typeof import('../../../src/agent-shim/planboard-mcp')
const agentFile = join(userData, 'agent.json')
const toolsFile = join(userData, 'agent-tools.json')

/** Sends one line through the shim; returns the parsed lines it wrote to stdout. */
async function send(msg: unknown): Promise<any[]> {
  const out: string[] = []
  await shim.forward(JSON.stringify(msg), (s) => void out.push(s))
  return out.join('').split('\n').filter(Boolean).map((l) => JSON.parse(l))
}

beforeAll(async () => {
  server = await import('../../../src/main/agent/server')
  shim = await import('../../../src/agent-shim/planboard-mcp')
  process.env.ROADWORKS_AGENT_FILE = agentFile
  process.env.ROADWORKS_LAUNCH = JSON.stringify(['C:\\fake\\RoadWorks.exe', '--hidden'])
})

afterAll(async () => {
  await server.stopAgentServer()
  rmSync(userData, { recursive: true, force: true })
})

beforeEach(() => {
  spawned.length = 0
  calls.length = 0
  vi.restoreAllMocks()
})

/** agent.json names this test process as RoadWorks' pid; 'exited' makes that pid look gone, as after RoadWorks quits. */
function planner(was: 'exited'): void {
  if (was === 'exited') {
    vi.spyOn(process, 'kill').mockImplementation(() => {
      throw Object.assign(new Error('no such process'), { code: 'ESRCH' })
    })
  }
}

describe('agent-tools.json', () => {
  it('is written beside agent.json when the agent server starts: the exact tools/list result', async () => {
    await server.startAgentServer(host, 0)
    const saved = JSON.parse(readFileSync(toolsFile, 'utf8'))
    const listed = (await handleMcp({ jsonrpc: '2.0', id: 1, method: 'tools/list' }, host, { client: 'x' })).body as any
    expect(saved).toEqual({ version: '9.9.9', name: 'roadworks', instructions: 'Use RoadWorks tools.', tools: listed.result.tools })
    expect(saved.tools.map((t: any) => t.name)).toEqual(['get_context', 'add_nodes'])
  })
})

describe('the stdio shim while RoadWorks is running', () => {
  it('relays everything, the handshake included', async () => {
    await server.startAgentServer(host, 0)
    // Make the saved file differ from the live answer, so a local answer would show.
    writeFileSync(toolsFile, JSON.stringify({ version: 'saved', tools: [] }))
    const [init] = await send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', clientInfo: { name: 'claude-code' } } })
    expect(init.result.serverInfo).toEqual({ name: 'roadworks', version: '9.9.9' })
    const [list] = await send({ jsonrpc: '2.0', id: 2, method: 'tools/list' })
    expect(list.result.tools).toHaveLength(2)
    expect(spawned).toEqual([])
    await server.writeToolsFile(host)
  })
})

describe('the stdio shim while RoadWorks is not running', () => {
  it('answers initialize, notifications/initialized, ping and tools/list itself without starting it', async () => {
    await server.startAgentServer(host, 0)
    await server.stopAgentServer()
    const [init] = await send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'claude-code', version: '1' } } })
    // The same answer RoadWorks gives.
    const live = (await handleMcp({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } }, host, { client: 'x' })).body
    expect(init).toEqual(live)
    expect(init.result.protocolVersion).toBe('2025-06-18')
    const [old] = await send({ jsonrpc: '2.0', id: 9, method: 'initialize', params: { protocolVersion: '1999-01-01' } })
    expect(old.result.protocolVersion).toBe('2025-11-25')
    expect(await send({ jsonrpc: '2.0', method: 'notifications/initialized' })).toEqual([])
    expect(await send({ jsonrpc: '2.0', id: 2, method: 'ping' })).toEqual([{ jsonrpc: '2.0', id: 2, result: {} }])
    const [list] = await send({ jsonrpc: '2.0', id: 3, method: 'tools/list' })
    const liveList = (await handleMcp({ jsonrpc: '2.0', id: 3, method: 'tools/list' }, host, { client: 'x' })).body
    expect(list).toEqual(liveList)
    expect(spawned).toEqual([])
    expect(calls).toEqual([])
  })

  it('starts it for tools/call, waits, and relays the answer', async () => {
    await server.stopAgentServer()
    planner('exited')
    const [res] = await send({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'get_context', arguments: {} } })
    expect(spawned).toEqual([['C:\\fake\\RoadWorks.exe', '--hidden']])
    expect(calls).toEqual(['get_context'])
    expect(res).toEqual({ jsonrpc: '2.0', id: 4, result: { content: [{ type: 'text', text: 'ran get_context' }] } })
  }, 15_000)

  it('starts it for tools/list when there is no agent-tools.json yet (the old behaviour)', async () => {
    await server.stopAgentServer()
    planner('exited')
    rmSync(toolsFile, { force: true })
    const [list] = await send({ jsonrpc: '2.0', id: 5, method: 'tools/list' })
    expect(spawned).toHaveLength(1)
    expect(list.result.tools.map((t: any) => t.name)).toEqual(['get_context', 'add_nodes'])
  }, 15_000)
})

describe('the stdio shim while RoadWorks is busy', () => {
  it('waits for a RoadWorks whose process is running but whose /health is slow, and never starts another', async () => {
    await server.stopAgentServer()
    // A RoadWorks that takes 3 s to answer /health (the shim's first check gives up after 2 s).
    const slow = http.createServer((req, res) => {
      if (req.url === '/health') {
        setTimeout(() => res.end(JSON.stringify({ ok: true, app: 'roadworks' })), 3000)
        return
      }
      let body = ''
      req.on('data', (c) => (body += c))
      req.on('end', () => {
        const m = JSON.parse(body)
        res.setHeader('Content-Type', 'application/json')
        res.end(JSON.stringify({ jsonrpc: '2.0', id: m.id, result: { content: [{ type: 'text', text: 'busy but here' }] } }))
      })
    })
    await new Promise<void>((r) => slow.listen(0, '127.0.0.1', () => r()))
    const port = (slow.address() as { port: number }).port
    // Its agent.json: this test process stands in for RoadWorks' still-running process.
    writeFileSync(agentFile, JSON.stringify({ port, token: 'x'.repeat(43), pid: process.pid, launch: ['C:\\fake\\RoadWorks.exe', '--hidden'] }))
    try {
      const [res] = await send({ jsonrpc: '2.0', id: 11, method: 'tools/call', params: { name: 'get_context', arguments: {} } })
      expect(res).toEqual({ jsonrpc: '2.0', id: 11, result: { content: [{ type: 'text', text: 'busy but here' }] } })
      expect(spawned).toEqual([])
    } finally {
      slow.closeAllConnections()
      await new Promise<void>((r) => slow.close(() => r()))
    }
  }, 20_000)
})

describe('localAnswer', () => {
  const saved = { version: '1.0.0', tools: [] }
  it('leaves tools/call, batches, unknown requests and the no-file case to RoadWorks', () => {
    expect(shim.localAnswer({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'x' } }, saved)).toBeUndefined()
    expect(shim.localAnswer([{ jsonrpc: '2.0', id: 1, method: 'ping' }], saved)).toBeUndefined()
    expect(shim.localAnswer({ jsonrpc: '2.0', id: 1, method: 'something/else' }, saved)).toBeUndefined()
    expect(shim.localAnswer({ jsonrpc: '2.0', id: 1, method: 'tools/list' }, null)).toBeUndefined()
    expect(shim.localAnswer({ jsonrpc: '2.0', id: 1, method: 'initialize' }, null)).toBeUndefined()
  })
  it('swallows notifications and answers the empty resource/prompt lists like RoadWorks', () => {
    expect(shim.localAnswer({ jsonrpc: '2.0', method: 'notifications/cancelled', params: {} }, saved)).toBeNull()
    expect(shim.localAnswer({ jsonrpc: '2.0', id: 7, method: 'prompts/list' }, saved)).toEqual({ jsonrpc: '2.0', id: 7, result: { prompts: [] } })
  })
})
