import { app } from 'electron'
import { execFile } from 'child_process'
import { join } from 'path'
import { entryObject, tomlBlock, type ServerEntry } from '../../shared/agent/clientConfigs'
import { DEFAULT_TOOLS_FILE } from '../../shared/agent/defaultTools'
import { suiteConnectorPath } from '../launcher'
import { agentFile, launchCommand } from './server'

/** A file in resources/mcp: shipped beside the app, or in resources/ while developing. */
function mcpResource(name: string): string {
  return app.isPackaged ? join(process.resourcesPath, 'mcp', name) : join(app.getAppPath(), 'resources', 'mcp', name)
}

/** The old stdio bridge's path (roadworks-mcp.cjs, run by RoadWorks.exe). */
export function shimPath(): string {
  return mcpResource('roadworks-mcp.cjs')
}

/** The tool list shipped in the build, for Works Connector to answer from before RoadWorks has ever run. */
export function defaultToolsPath(): string {
  return mcpResource(DEFAULT_TOOLS_FILE)
}

/** The old bridge: RoadWorks.exe runs roadworks-mcp.cjs. The Agent panel's own runs use it (RoadWorks is open then). */
export function serverEntry(): ServerEntry {
  return {
    command: process.execPath,
    args: [shimPath()],
    env: { ELECTRON_RUN_AS_NODE: '1', ROADWORKS_AGENT_FILE: agentFile(), ROADWORKS_LAUNCH: JSON.stringify(launchCommand(['--hidden'])) }
  }
}

/** Works Connector's entry: no RoadWorks process runs until the AI uses a tool or the user opens RoadWorks. */
export function connectorEntry(connector: string): ServerEntry {
  return {
    command: connector,
    args: ['--app', 'roadworks', '--agent-file', agentFile(), '--default-tools', defaultToolsPath(), '--launch', process.execPath, '--hidden'],
    env: {}
  }
}

/**
 * What Settings > Agents' copy-paste setup shows: Works Connector's entry when BaseWorks names one (the same entry
 * BaseWorks writes), else the old bridge (a dev or source run).
 */
export async function clientEntry(): Promise<ServerEntry> {
  const connector = await suiteConnectorPath()
  return connector ? connectorEntry(connector) : serverEntry()
}

/** Finds a command on PATH (where.exe / which). */
export function which(cmd: string, platform = process.platform): Promise<string | null> {
  return new Promise((resolve) => {
    execFile(platform === 'win32' ? 'where.exe' : 'which', [cmd], { windowsHide: true, timeout: 5000 }, (err, out) => {
      if (err) return resolve(null)
      const lines = String(out).split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
      // On Windows prefer a real .exe over a .cmd shim (execFile can run it without a shell).
      resolve(lines.find((l) => /\.exe$/i.test(l)) ?? lines[0] ?? null)
    })
  })
}

/** Copy-paste configs for any other MCP client. */
export function snippets(port: number | null, token: string | null, entry = serverEntry()): { json: string; toml: string; http: string } {
  return {
    json: JSON.stringify({ mcpServers: { roadworks: entryObject(entry) } }, null, 2),
    toml: tomlBlock(entry) + '\n',
    http: port ? `URL: http://127.0.0.1:${port}/mcp\nHeader: Authorization: Bearer ${token ?? '(see agent.json)'}\n(only while RoadWorks is running)` : 'The local server is not running.'
  }
}
