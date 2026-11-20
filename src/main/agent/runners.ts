import { spawn, type ChildProcess } from 'child_process'
import { app, net } from 'electron'
import { promises as fsp } from 'fs'
import { join } from 'path'
import { tmpdir } from 'os'
import type { AgentSettings } from '../../shared/api'
import { MCP_INSTRUCTIONS, TOOLS } from '../../shared/agent/tools'
import type { ToolResult } from '../../shared/agent/mcpProtocol'
import { state } from '../state'
import { agentHost } from './host'
import { endpoint, type AgentEndpoint } from './server'
import { serverEntry, which } from './connect'
import { getSecret } from './secrets'

export type RunEvent =
  | { runId: string; kind: 'start'; runner: string }
  | { runId: string; kind: 'text'; text: string }
  | { runId: string; kind: 'tool'; tool: string; ok?: boolean; detail?: string }
  | { runId: string; kind: 'error'; text: string }
  | { runId: string; kind: 'done'; ok: boolean; text?: string }

export interface RunRequest {
  runId: string
  runner: AgentSettings['runner']
  prompt: string
  settings: AgentSettings
}

const running = new Map<string, { child?: ChildProcess; abort?: AbortController }>()

function emit(e: RunEvent): void {
  const w = state.win
  if (w && !w.isDestroyed()) w.webContents.send('pb:agent.run', e)
}

const RUNNER_NAMES: Record<string, string> = { claude: 'Claude', codex: 'Codex', endpoint: 'Endpoint', custom: 'Agent' }

/** Quotes one argument for cmd.exe when a .cmd launcher forces a shell. */
function winQuote(a: string): string {
  return /[\s"&|<>^]/.test(a) ? '"' + a.replace(/"/g, '""') + '"' : a
}

/**
 * A run's scratch folder: a fresh folder with an unguessable name, made 0700 in one step. Its files carry the agent server's
 * token, so only this user may read them (modes are ignored on Windows, where the temp folder is the user's own already).
 */
function runDir(): Promise<string> {
  return fsp.mkdtemp(join(tmpdir(), 'planboard-agent-'))
}

const PRIVATE = { encoding: 'utf8', mode: 0o600 } as const
const RUN_ID = /^[0-9A-Za-z_-]{1,64}$/

/** Claude Code over HTTP MCP: RoadWorks' tools only, prompt on stdin, stream-json out. */
async function claudeArgs(req: RunRequest, ep: AgentEndpoint, dir: string): Promise<{ cmd: string; args: string[] }> {
  const exe = await which('claude')
  if (!exe) throw new Error('Claude Code (the claude command) is not installed or not on PATH.')
  const cfg = join(dir, 'mcp.json')
  await fsp.writeFile(cfg, JSON.stringify({
    mcpServers: { roadworks: { type: 'http', url: `http://127.0.0.1:${ep.port}/mcp`, headers: { Authorization: `Bearer ${ep.token}`, 'X-RoadWorks-Client': 'Claude', 'X-RoadWorks-Run': req.runId } } }
  }), PRIVATE)
  return { cmd: exe, args: ['-p', '--output-format', 'stream-json', '--verbose', '--mcp-config', cfg, '--strict-mcp-config', '--allowedTools', 'mcp__roadworks', '--max-turns', '40'] }
}

/** Codex exec through the stdio shim (Codex's MCP support is stdio-first). */
async function codexArgs(req: RunRequest): Promise<{ cmd: string; args: string[] }> {
  const exe = await which('codex')
  if (!exe) throw new Error('Codex (the codex command) is not installed or not on PATH.')
  const e = serverEntry()
  const env = { ...e.env, ROADWORKS_RUN_ID: req.runId, ROADWORKS_CLIENT: 'Codex' }
  const toml = (v: string): string => JSON.stringify(v)
  return {
    cmd: exe,
    args: [
      'exec', '--json', '--skip-git-repo-check', '--sandbox', 'read-only',
      '-c', `mcp_servers.roadworks.command=${toml(e.command)}`,
      '-c', `mcp_servers.roadworks.args=[${e.args.map(toml).join(',')}]`,
      '-c', `mcp_servers.roadworks.env={${Object.entries(env).map(([k, v]) => `${k}=${toml(v)}`).join(',')}}`,
      '-c', 'mcp_servers.roadworks.startup_timeout_sec=30',
      '-c', 'mcp_servers.roadworks.tool_timeout_sec=180',
      '-c', 'approval_policy="never"',
      '-'
    ]
  }
}

/** Reads stream-json (Claude) or --json (Codex) lines into transcript events. */
export function parseLine(runId: string, line: string): RunEvent[] {
  let j: any
  try {
    j = JSON.parse(line)
  } catch {
    return line.trim() ? [{ runId, kind: 'text', text: line }] : []
  }
  const out: RunEvent[] = []
  // Claude Code stream-json
  if (j.type === 'assistant' && Array.isArray(j.message?.content)) {
    for (const c of j.message.content) {
      if (c.type === 'text' && c.text?.trim()) out.push({ runId, kind: 'text', text: c.text })
      if (c.type === 'tool_use') out.push({ runId, kind: 'tool', tool: String(c.name).replace(/^mcp__roadworks__/, '') })
    }
  } else if (j.type === 'result') {
    out.push({ runId, kind: 'done', ok: !j.is_error, text: typeof j.result === 'string' ? j.result : undefined })
  }
  // Codex exec --json
  const item = j.item ?? j.msg
  if (j.type === 'item.completed' && item) {
    if (item.type === 'agent_message' && item.text) out.push({ runId, kind: 'text', text: item.text })
    if (item.type === 'mcp_tool_call') out.push({ runId, kind: 'tool', tool: String(item.tool ?? item.name ?? 'tool'), ok: item.status !== 'failed' })
    if (item.type === 'error' && item.message) out.push({ runId, kind: 'error', text: item.message })
  } else if (j.type === 'turn.failed' || j.type === 'error') {
    out.push({ runId, kind: 'error', text: String(j.error?.message ?? j.message ?? 'failed') })
  }
  return out
}

async function runProcess(req: RunRequest, cmd: string, args: string[], shell: boolean, dir: string): Promise<void> {
  const needsShell = shell || (process.platform === 'win32' && /\.(cmd|bat)$/i.test(cmd))
  const child = spawn(needsShell ? winQuote(cmd) : cmd, needsShell ? args.map(winQuote) : args, { cwd: dir, shell: needsShell, windowsHide: true, env: { ...process.env, ROADWORKS_RUN_ID: req.runId } })
  running.set(req.runId, { child })
  child.stdin?.end(req.prompt)
  let buf = ''
  let finalText: string | undefined
  let sawDone = false
  const onData = (chunk: Buffer): void => {
    buf += chunk.toString('utf8')
    let i: number
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim()
      buf = buf.slice(i + 1)
      for (const ev of parseLine(req.runId, line)) {
        if (ev.kind === 'done') {
          sawDone = true
          finalText = ev.text
        } else emit(ev)
        if (ev.kind === 'text') finalText = ev.text
      }
    }
  }
  child.stdout?.on('data', onData)
  let errText = ''
  child.stderr?.on('data', (c: Buffer) => {
    errText = (errText + c.toString('utf8')).slice(-4000)
  })
  await new Promise<void>((resolve) => {
    child.on('error', (e) => {
      emit({ runId: req.runId, kind: 'error', text: e.message })
      resolve()
    })
    child.on('close', (code) => {
      if (buf.trim()) onData(Buffer.from('\n'))
      const ok = code === 0
      if (!ok && !sawDone && errText.trim()) emit({ runId: req.runId, kind: 'error', text: errText.trim().split('\n').slice(-6).join('\n') })
      emit({ runId: req.runId, kind: 'done', ok: ok || sawDone, text: finalText })
      resolve()
    })
  })
}

/** OpenAI-compatible or Anthropic Messages tool loop over RoadWorks' tools (DeepSeek, OpenRouter, Ollama...). */
async function runEndpoint(req: RunRequest): Promise<void> {
  const cfg = req.settings.endpoint
  const key = (await getSecret('agent.endpoint')) ?? ''
  const abort = new AbortController()
  running.set(req.runId, { abort })
  const tools = TOOLS.filter((t) => t.name !== 'open_board')
  const meta = { client: cfg.name || 'Endpoint', runId: req.runId }
  const system = MCP_INSTRUCTIONS
  const base = cfg.baseUrl.replace(/\/+$/, '')
  const toText = (r: ToolResult): string => r.content.map((c) => (c.type === 'text' ? c.text : '[image rendered: the picture was shown to the user]')).join('\n').slice(0, 60_000)
  let last = ''
  try {
    if (cfg.api === 'anthropic') {
      const messages: any[] = [{ role: 'user', content: req.prompt }]
      for (let turn = 0; turn < 25; turn++) {
        const res = await net.fetch(base + '/v1/messages', {
          method: 'POST',
          signal: abort.signal,
          headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' },
          body: JSON.stringify({ model: cfg.model, max_tokens: 4096, system, tools: tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.inputSchema })), messages })
        })
        if (!res.ok) throw new Error(`${res.status} ${(await res.text()).slice(0, 300)}`)
        const j: any = await res.json()
        messages.push({ role: 'assistant', content: j.content })
        const uses = (j.content ?? []).filter((c: any) => c.type === 'tool_use')
        for (const c of j.content ?? []) if (c.type === 'text' && c.text.trim()) emit({ runId: req.runId, kind: 'text', text: (last = c.text) })
        if (!uses.length) break
        const results = []
        for (const u of uses) {
          emit({ runId: req.runId, kind: 'tool', tool: u.name })
          const r = await agentHost.call(u.name, u.input ?? {}, meta)
          results.push({
            type: 'tool_result',
            tool_use_id: u.id,
            is_error: !!r.isError,
            content: r.content.map((c) => (c.type === 'text' ? { type: 'text', text: c.text } : { type: 'image', source: { type: 'base64', media_type: c.mimeType, data: c.data } }))
          })
        }
        messages.push({ role: 'user', content: results })
      }
    } else {
      const messages: any[] = [{ role: 'system', content: system }, { role: 'user', content: req.prompt }]
      for (let turn = 0; turn < 25; turn++) {
        const res = await net.fetch(base + '/chat/completions', {
          method: 'POST',
          signal: abort.signal,
          headers: { 'content-type': 'application/json', ...(key ? { authorization: `Bearer ${key}` } : {}) },
          body: JSON.stringify({ model: cfg.model, messages, tools: tools.map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.inputSchema } })) })
        })
        if (!res.ok) throw new Error(`${res.status} ${(await res.text()).slice(0, 300)}`)
        const j: any = await res.json()
        const m = j.choices?.[0]?.message
        if (!m) throw new Error('the endpoint returned no message')
        messages.push(m)
        if (m.content?.trim()) emit({ runId: req.runId, kind: 'text', text: (last = m.content) })
        if (!m.tool_calls?.length) break
        for (const call of m.tool_calls) {
          let args: Record<string, unknown> = {}
          try {
            args = JSON.parse(call.function.arguments || '{}')
          } catch {
            args = {}
          }
          emit({ runId: req.runId, kind: 'tool', tool: call.function.name })
          const r = await agentHost.call(call.function.name, args, meta)
          messages.push({ role: 'tool', tool_call_id: call.id, content: toText(r) })
        }
      }
    }
    emit({ runId: req.runId, kind: 'done', ok: true, text: last })
  } catch (e) {
    if (abort.signal.aborted) emit({ runId: req.runId, kind: 'done', ok: false, text: 'Stopped.' })
    else {
      emit({ runId: req.runId, kind: 'error', text: (e as Error).message })
      emit({ runId: req.runId, kind: 'done', ok: false })
    }
  }
}

export async function startRun(req: RunRequest): Promise<void> {
  const ep = endpoint()
  emit({ runId: req.runId, kind: 'start', runner: RUNNER_NAMES[req.runner] ?? req.runner })
  let dir: string | null = null
  try {
    // The id comes from the window; it names headers and the running-map entry, so it is kept to what newId() makes.
    if (typeof req.runId !== 'string' || !RUN_ID.test(req.runId)) throw new Error('The run id is not valid.')
    if (!ep) throw new Error('RoadWorks\'s agent server is not running.')
    if (req.runner === 'endpoint') return void (await runEndpoint(req))
    dir = await runDir()
    if (req.runner === 'claude') {
      const { cmd, args } = await claudeArgs(req, ep, dir)
      return void (await runProcess(req, cmd, args, false, dir))
    }
    if (req.runner === 'codex') {
      const { cmd, args } = await codexArgs(req)
      return void (await runProcess(req, cmd, args, false, dir))
    }
    // Custom: a command line with {mcp_config} (a Claude-style JSON file) and {prompt_file}.
    const cfg = join(dir, 'mcp.json')
    await fsp.writeFile(cfg, JSON.stringify({ mcpServers: { roadworks: { ...serverEntry(), env: { ...serverEntry().env, ROADWORKS_RUN_ID: req.runId, ROADWORKS_CLIENT: 'Agent' } } } }, null, 2), PRIVATE)
    const promptFile = join(dir, 'prompt.txt')
    await fsp.writeFile(promptFile, req.prompt, PRIVATE)
    const line = req.settings.customCommand.replace(/\{mcp_config\}/g, winQuote(cfg)).replace(/\{prompt_file\}/g, winQuote(promptFile))
    if (!line.trim()) throw new Error('Set the custom command in Settings > Agents first.')
    await runProcess(req, line, [], true, dir)
  } catch (e) {
    emit({ runId: req.runId, kind: 'error', text: (e as Error).message })
    emit({ runId: req.runId, kind: 'done', ok: false })
  } finally {
    running.delete(req.runId)
    if (dir) void fsp.rm(dir, { recursive: true, force: true }).catch(() => {})
  }
}

export function stopRun(runId: string): void {
  const r = running.get(runId)
  if (!r) return
  r.abort?.abort()
  if (r.child && !r.child.killed) {
    if (process.platform === 'win32' && r.child.pid) spawn('taskkill', ['/pid', String(r.child.pid), '/t', '/f'], { windowsHide: true })
    else r.child.kill('SIGTERM')
  }
}

export async function runnerAvailable(): Promise<Record<string, boolean>> {
  return { claude: !!(await which('claude')), codex: !!(await which('codex')), endpoint: true, custom: true, version: !!app.getVersion() }
}
