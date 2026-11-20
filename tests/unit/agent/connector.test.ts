import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from 'vitest'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { dirname, join } from 'path'
import type { McpHost } from '../../../src/shared/agent/mcpProtocol'
import { handleMcp } from '../../../src/shared/agent/mcpProtocol'
import { MCP_INSTRUCTIONS, MCP_SERVER_NAME, TOOLS } from '../../../src/shared/agent/tools'
import type { CallMeta } from '../../../src/main/agent/bridge'

// Everything lives in a temp folder: user data, the folder "beside RoadWorks.exe", and BaseWorks'.
const root = mkdtempSync(join(tmpdir(), 'pb-connector-'))
const userData = join(root, 'userData')
const exeDir = join(root, 'RoadWorks')
mkdirSync(userData)
mkdirSync(exeDir)

vi.mock('electron', () => ({
  app: {
    isPackaged: false,
    getAppPath: () => 'C:\\src\\RoadWorks',
    getVersion: () => '2.2.2',
    getPath: (name: string) => (name === 'exe' ? join(exeDir, 'RoadWorks.exe') : userData)
  }
}))

const CONNECTOR = 'C:\\Users\\Alex Smith\\BaseWorks\\WorksConnector.exe'
const settingsFile = join(exeDir, 'RoadWorks.settings.json')

let connect: typeof import('../../../src/main/agent/connect')
let server: typeof import('../../../src/main/agent/server')
let launcher: typeof import('../../../src/main/launcher')

beforeAll(async () => {
  connect = await import('../../../src/main/agent/connect')
  server = await import('../../../src/main/agent/server')
  launcher = await import('../../../src/main/launcher')
})

afterAll(() => {
  rmSync(root, { recursive: true, force: true })
})

beforeEach(() => {
  rmSync(settingsFile, { force: true })
})

/** BaseWorks' settings file beside RoadWorks.exe (fields as BaseWorks writes them). */
function suite(fields: Record<string, unknown>): void {
  writeFileSync(settingsFile, JSON.stringify({ ManagedBy: 'BaseWorks', DataFolder: 'C:\\Data\\RoadWorks', ...fields }, null, 2))
}

describe('the shipped tool list (agent-tools.default.json)', () => {
  it('is generated at build time from the real tool definitions, in the same shape the app writes to agent-tools.json', async () => {
    // Run the build step in a folder with its own package.json.
    const build = mkdtempSync(join(root, 'build-'))
    writeFileSync(join(build, 'package.json'), JSON.stringify({ version: '7.7.7' }))
    const cwd = process.cwd()
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    process.chdir(build)
    try {
      await import('../../../scripts/make-default-tools')
    } finally {
      process.chdir(cwd)
      log.mockRestore()
    }
    const shipped = JSON.parse(readFileSync(join(build, 'resources', 'mcp', 'agent-tools.default.json'), 'utf8'))

    // What the running app writes beside agent.json for the same version.
    const host: McpHost<CallMeta> = { serverInfo: { name: MCP_SERVER_NAME, version: '7.7.7' }, instructions: MCP_INSTRUCTIONS, tools: () => TOOLS, call: async () => ({ content: [] }) }
    await server.writeToolsFile(host)
    const written = JSON.parse(readFileSync(join(userData, 'agent-tools.json'), 'utf8'))
    expect(shipped).toEqual(written)
    expect(Object.keys(shipped)).toEqual(['version', 'name', 'instructions', 'tools'])
    expect(shipped.version).toBe('7.7.7')
    expect(shipped.name).toBe('roadworks')
    expect(shipped.tools.map((t: { name: string }) => t.name)).toEqual(TOOLS.map((t) => t.name))
    // Exactly the tools/list result RoadWorks gives.
    const listed = (await handleMcp({ jsonrpc: '2.0', id: 1, method: 'tools/list' }, host, { client: 'x' })).body as { result: { tools: unknown[] } }
    expect(shipped.tools).toEqual(listed.result.tools)
  })
})

describe("RoadWorks' /mcp server", () => {
  const host: McpHost<CallMeta> = { serverInfo: { name: 'roadworks', version: '2.2.2' }, instructions: '', tools: () => [], call: async () => ({ content: [] }) }
  const ask = async (method: string, id: unknown = 1): Promise<unknown> => (await handleMcp({ jsonrpc: '2.0', id, method, params: {} }, host, { client: 'x' })).body

  it('answers the list methods and the optional ones the same way a closed RoadWorks is answered', async () => {
    expect(await ask('prompts/list')).toEqual({ jsonrpc: '2.0', id: 1, result: { prompts: [] } })
    expect(await ask('resources/list')).toEqual({ jsonrpc: '2.0', id: 1, result: { resources: [] } })
    expect(await ask('resources/templates/list')).toEqual({ jsonrpc: '2.0', id: 1, result: { resourceTemplates: [] } })
    expect(await ask('logging/setLevel')).toEqual({ jsonrpc: '2.0', id: 1, result: {} })
    expect(await ask('completion/complete')).toEqual({ jsonrpc: '2.0', id: 1, result: { completion: { values: [] } } })
  })

  it('refuses unknown methods with -32601 and says nothing to notifications', async () => {
    expect(await ask('sampling/createMessage', 7)).toEqual({ jsonrpc: '2.0', id: 7, error: { code: -32601, message: 'Method not found: sampling/createMessage' } })
    const n = await handleMcp({ jsonrpc: '2.0', method: 'logging/setLevel', params: { level: 'info' } }, host, { client: 'x' })
    expect(n).toEqual({ status: 202, body: null })
  })
})

describe("RoadWorks' /mcp server is stateless (Works Connector may have answered initialize itself)", () => {
  const seen: string[] = []
  const host: McpHost<CallMeta> = {
    serverInfo: { name: 'roadworks', version: '2.2.3' },
    instructions: '',
    tools: () => [{ name: 'get_context', title: 'Get context', description: 'Reads the board.', inputSchema: { type: 'object', properties: {} }, write: false, hub: true }],
    async call(name, _args, meta) {
      seen.push(meta.client)
      return { content: [{ type: 'text', text: `ran ${name}` }] }
    }
  }
  const post = async (port: number, token: string, body: unknown, headers: Record<string, string>): Promise<{ status: number; json: unknown }> => {
    const res = await fetch(`http://127.0.0.1:${port}/mcp`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', ...headers }, body: JSON.stringify(body) })
    return { status: res.status, json: await res.json() }
  }

  afterAll(async () => {
    await server.stopAgentServer()
  })

  it('answers a tools/call that is the very first request, with no initialize and no session id', async () => {
    const ep = await server.startAgentServer(host, 0)
    // The connector's open check: GET /health, with the token (harmless).
    const health = await fetch(`http://127.0.0.1:${ep.port}/health`, { headers: { Authorization: `Bearer ${ep.token}` } })
    expect(health.status).toBe(200)
    const call = { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'get_context', arguments: {} } }
    expect(await post(ep.port, ep.token, call, { 'X-Works-Client': 'claude-code' })).toEqual({ status: 200, json: { jsonrpc: '2.0', id: 1, result: { content: [{ type: 'text', text: 'ran get_context' }] } } })
    expect((await post(ep.port, ep.token, { jsonrpc: '2.0', id: 2, method: 'tools/list' }, { 'X-Works-Client': 'codex-mcp-client' })).status).toBe(200)
    // The client's name for toasts and history: X-Works-Client, else the old bridge's X-RoadWorks-Client.
    await post(ep.port, ep.token, { ...call, id: 3 }, { 'X-Works-Client': 'cursor-vscode' })
    await post(ep.port, ep.token, { ...call, id: 4 }, { 'X-RoadWorks-Client': 'Codex' })
    await post(ep.port, ep.token, { ...call, id: 5 }, {})
    expect(seen).toEqual(['Claude Code', 'Cursor', 'Codex', 'Agent'])
  })
})

describe('/health while RoadWorks starts', () => {
  it('answers 503 until the window can take tool calls, then 200', async () => {
    await server.stopAgentServer()
    let ready = false
    const host: McpHost<CallMeta> = { serverInfo: { name: 'roadworks', version: '2.2.3' }, instructions: '', tools: () => [], call: async () => ({ content: [] }) }
    const ep = await server.startAgentServer(host, 0, () => ready)
    try {
      // agent.json is already written; Works Connector also needs /health 200 before it relays a call.
      expect(JSON.parse(readFileSync(join(userData, 'agent.json'), 'utf8')).port).toBe(ep.port)
      const starting = await fetch(`http://127.0.0.1:${ep.port}/health`)
      expect(starting.status).toBe(503)
      expect(await starting.json()).toMatchObject({ ok: false, ready: false, app: 'roadworks' })
      ready = true
      const up = await fetch(`http://127.0.0.1:${ep.port}/health`)
      expect(up.status).toBe(200)
      expect(await up.json()).toMatchObject({ ok: true, ready: true, app: 'roadworks' })
    } finally {
      await server.stopAgentServer()
    }
  })
})

describe('Settings > Agents', () => {
  it("shows Works Connector's entry, the one BaseWorks writes, when BaseWorks names ConnectorPath", async () => {
    suite({ ConnectorPath: CONNECTOR })
    const entry = await connect.clientEntry()
    expect(entry).toEqual({
      command: CONNECTOR,
      args: ['--app', 'roadworks', '--agent-file', join(userData, 'agent.json'), '--default-tools', join('C:\\src\\RoadWorks', 'resources', 'mcp', 'agent-tools.default.json'), '--launch', process.execPath, '--hidden'],
      env: {}
    })
    // The copy-paste setup: no env, the connector needs none.
    const s = connect.snippets(null, null, entry)
    expect(JSON.parse(s.json)).toEqual({ mcpServers: { roadworks: { command: CONNECTOR, args: entry.args } } })
    expect(s.toml).toContain('startup_timeout_sec = 30')
    expect(s.toml).not.toContain('.env]')
  })

  it('falls back to the old bridge without ConnectorPath (a dev or source run)', async () => {
    suite({})
    expect(await connect.clientEntry()).toEqual(connect.serverEntry())
    rmSync(settingsFile)
    expect(await connect.clientEntry()).toEqual(connect.serverEntry())
    expect(connect.serverEntry().command).toBe(process.execPath)
    expect(connect.serverEntry().env.ELECTRON_RUN_AS_NODE).toBe('1')
  })
})

describe('Settings > Agents: AI apps through BaseWorks', () => {
  // Stands in for BaseWorks.exe: RoadWorks checks that it is there. It is not a program, so it never starts.
  const SUITE = join(root, 'BaseWorks', 'BaseWorks.exe')
  beforeAll(() => {
    mkdirSync(dirname(SUITE), { recursive: true })
    writeFileSync(SUITE, 'not a program')
  })

  it('shows the AI apps BaseWorks last saw, read again each time (BaseWorks rewrites the file while RoadWorks runs)', async () => {
    suite({ ConnectorPath: CONNECTOR, SuitePath: SUITE, AiApps: ['Claude Code', 'Codex'] })
    expect(await launcher.suiteAiApps()).toEqual({ suitePath: SUITE, connected: ['Claude Code', 'Codex'], managed: true })
    suite({ ConnectorPath: CONNECTOR, SuitePath: SUITE, AiApps: [] })
    expect(await launcher.suiteAiApps()).toEqual({ suitePath: SUITE, connected: [], managed: true })
    // With a BOM, and SuitePath without ConnectorPath.
    writeFileSync(settingsFile, '\uFEFF' + JSON.stringify({ SuitePath: SUITE, AiApps: ['Cursor'] }))
    expect(await launcher.suiteAiApps()).toEqual({ suitePath: SUITE, connected: ['Cursor'], managed: false })
  })

  it('counts AiApps that is missing or not a list of names as none', async () => {
    const cases: [unknown, string[]][] = [
      [undefined, []],
      [null, []],
      ['Claude Code', []],
      [{ 0: 'Codex' }, []],
      [['Codex', 7, null, '', 'Cursor'], ['Codex', 'Cursor']]
    ]
    for (const [AiApps, connected] of cases) {
      suite({ ConnectorPath: CONNECTOR, SuitePath: SUITE, AiApps })
      expect(await launcher.suiteAiApps()).toEqual({ suitePath: SUITE, connected, managed: true })
    }
  })

  it('has no BaseWorks to open when SuitePath is missing (before BaseWorks 1.0.5), not there, or not a full path to a file', async () => {
    suite({ ConnectorPath: CONNECTOR })
    expect(await launcher.suiteAiApps()).toEqual({ suitePath: null, connected: [], managed: true })
    suite({ ConnectorPath: CONNECTOR, SuitePath: join(root, 'Old Suite', 'BaseWorks.exe'), AiApps: ['Codex'] })
    expect(await launcher.suiteAiApps()).toEqual({ suitePath: null, connected: ['Codex'], managed: true })
    await expect(launcher.openSuiteAiApps()).rejects.toThrow('BaseWorks was not found.')
    suite({ ConnectorPath: CONNECTOR, SuitePath: 'BaseWorks.exe' })
    expect((await launcher.suiteAiApps()).suitePath).toBeNull()
    suite({ ConnectorPath: CONNECTOR, SuitePath: dirname(SUITE) })
    expect((await launcher.suiteAiApps()).suitePath).toBeNull()
  })

  it('is not managed without BaseWorks (a dev or source run)', async () => {
    const none = { suitePath: null, connected: [], managed: false }
    expect(await launcher.suiteAiApps()).toEqual(none)
    // A settings file with only DataFolder, and one that isn't JSON.
    suite({})
    expect(await launcher.suiteAiApps()).toEqual(none)
    writeFileSync(settingsFile, '{ not json')
    expect(await launcher.suiteAiApps()).toEqual(none)
  })

  it("reports a BaseWorks that can't be started instead of taking RoadWorks down", async () => {
    suite({ ConnectorPath: CONNECTOR, SuitePath: SUITE })
    await expect(launcher.openSuiteAiApps()).rejects.toThrow()
  })
})
