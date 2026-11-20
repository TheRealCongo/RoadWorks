import { ipcMain } from 'electron'
import { agentHost } from './host'
import { DEFAULT_PORT, endpoint, startAgentServer } from './server'
import { agentReady, wireAgentBridge } from './bridge'
import { clientEntry, snippets } from './connect'
import { runnerAvailable, startRun, stopRun, type RunRequest } from './runners'
import { hasSecret, setSecret } from './secrets'
import { openSuiteAiApps, suiteAiApps } from '../launcher'

/** Starts the built-in MCP server and wires the Agent IPC (Settings > Agents, Agent panel). */
export function registerAgentIpc(): void {
  ipcMain.handle('pb:agent.endpoint', () => {
    const e = endpoint()
    return e ? { port: e.port, url: `http://127.0.0.1:${e.port}/mcp` } : null
  })
  // BaseWorks connects AI apps; Settings > Agents shows what it last saw and opens it to change that.
  ipcMain.handle('pb:agent.aiApps', () => suiteAiApps())
  ipcMain.handle('pb:agent.openSuite', () => openSuiteAiApps())
  // Works Connector's entry when BaseWorks names one, else the old bridge.
  ipcMain.handle('pb:agent.snippets', async () => {
    const e = endpoint()
    return snippets(e?.port ?? null, e?.token ?? null, await clientEntry())
  })
  ipcMain.handle('pb:agent.run', (_e, req: RunRequest) => {
    void startRun(req)
  })
  ipcMain.handle('pb:agent.stop', (_e, runId: string) => stopRun(runId))
  ipcMain.handle('pb:agent.runners', () => runnerAvailable())
  ipcMain.handle('pb:agent.setEndpointKey', (_e, key: string | null) => setSecret('agent.endpoint', key))
  ipcMain.handle('pb:agent.hasEndpointKey', () => hasSecret('agent.endpoint'))
  // The server listens at once, but /health says ready (200) only after the window's page says it can take calls.
  wireAgentBridge()
  void startAgentServer(agentHost, DEFAULT_PORT, agentReady).catch((e) => console.error('agent server failed', e))
}
