import { test, expect } from '@playwright/test'
import { spawn } from 'child_process'
import { readFileSync } from 'fs'
import { join } from 'path'
import { launch, createWorkspace, workspaceDir, boardJson, closeLikeUser, tmpDir } from './helpers'

const ELECTRON: string = require('electron')
const MAIN = join(__dirname, '../../out/main/index.js')

/** A tools/call relayed the way Works Connector does it: straight to /mcp with the token from agent.json. */
async function call(ep: { port: number; token: string }, id: number): Promise<{ ms: number; body: any }> {
  const t0 = Date.now()
  const res = await fetch(`http://127.0.0.1:${ep.port}/mcp`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${ep.token}`, 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', 'X-Works-Client': 'claude-code' },
    body: JSON.stringify({ jsonrpc: '2.0', id, method: 'tools/call', params: { name: 'list_boards', arguments: {} } })
  })
  return { ms: Date.now() - t0, body: await res.json() }
}

test('the first tool call to a RoadWorks that is just starting waits for it and is answered at once, from the workspace it opens', async () => {
  test.setTimeout(120_000)
  // A user's RoadWorks: a workspace it reopens on start. Then it is closed.
  const userData = tmpDir('pb-e2e-ud-')
  const first = await launch(userData)
  await createWorkspace(first.page, workspaceDir(), 'Cold start')
  const title = (await boardJson(first.page)).title as string
  await closeLikeUser(first.app)

  // An AI app's first tool call starts RoadWorks hidden (and silent, like every test run). Like Works Connector, the
  // call goes out the moment agent.json names the new process and /health answers 200.
  const agentFile = join(userData, 'agent.json')
  const planner = spawn(ELECTRON, ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--mute-audio', MAIN, `--user-data-dir=${userData}`, '--hidden'], {
    env: { ...process.env, RW_E2E: '1' },
    stdio: 'ignore',
    windowsHide: true
  })
  try {
    const t0 = Date.now()
    let ep: { port: number; token: string; pid: number } | null = null
    const health: number[] = []
    while (!ep && Date.now() - t0 < 30_000) {
      try {
        const a = JSON.parse(readFileSync(agentFile, 'utf8'))
        if (a.pid === planner.pid) {
          const h = await fetch(`http://127.0.0.1:${a.port}/health`, { headers: { Authorization: `Bearer ${a.token}` } })
          if (!health.length || health[health.length - 1] !== h.status) health.push(h.status)
          if (h.status === 200) ep = a
        }
      } catch {
        // not written or not listening yet
      }
      if (!ep) await new Promise((r) => setTimeout(r, 25))
    }
    expect(ep).not.toBeNull()
    const firstCall = await call(ep!, 1)
    console.log(`/health went ${health.join(' -> ')}; RoadWorks ready after ${Date.now() - t0 - firstCall.ms} ms; first tool call answered in ${firstCall.ms} ms`)
    expect(firstCall.body.result?.isError).toBeFalsy()
    expect(JSON.parse(firstCall.body.result.content[0].text).map((b: { title: string }) => b.title)).toContain(title)
    // Far under the 60 s a lost call used to take.
    expect(firstCall.ms).toBeLessThan(10_000)
    const next = await call(ep!, 2)
    expect(next.ms).toBeLessThan(5_000)
  } finally {
    planner.kill()
  }
})
