/**
 * RoadWorks' MCP server entry as an MCP client's config holds it: the copy-paste setup in Settings > Agents.
 * BaseWorks writes the same entry into AI apps' configs when it connects them.
 */

/** How MCP clients start RoadWorks' stdio shim. */
export interface ServerEntry {
  command: string
  args: string[]
  env: Record<string, string>
}

export const SERVER_NAME = 'roadworks'

/** The entry as a client config writes it: Works Connector's entry has no env, so it gets none. */
export function entryObject(entry: ServerEntry): Record<string, unknown> {
  const { env, ...rest } = entry
  return { ...rest, ...(Object.keys(env).length ? { env } : {}) }
}

/** A TOML basic string: backslashes and quotes escaped, so Windows paths survive. */
export function tomlString(s: string): string {
  return '"' + s.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n').replace(/\t/g, '\\t') + '"'
}

/** Codex's [mcp_servers.roadworks] table, as BaseWorks writes it. */
export function tomlBlock(entry: ServerEntry): string {
  const lines = [
    `[mcp_servers.${SERVER_NAME}]`,
    `command = ${tomlString(entry.command)}`,
    `args = [${entry.args.map(tomlString).join(', ')}]`,
    'startup_timeout_sec = 30',
    'tool_timeout_sec = 180',
    ...(Object.keys(entry.env).length ? [`[mcp_servers.${SERVER_NAME}.env]`, ...Object.entries(entry.env).map(([k, v]) => `${k} = ${tomlString(v)}`)] : [])
  ]
  return lines.join('\n')
}
