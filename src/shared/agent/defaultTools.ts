import { toolsFileOf, type ToolsFile } from './mcpProtocol'
import { MCP_INSTRUCTIONS, MCP_SERVER_NAME, TOOLS } from './tools'

/**
 * The tool list shipped in the build (resources/mcp/agent-tools.default.json, written by scripts/make-default-tools.ts),
 * so Works Connector can answer an AI app's session start before RoadWorks has ever run on this PC.
 */
export const DEFAULT_TOOLS_FILE = 'agent-tools.default.json'

/** agent-tools.default.json for a version: the same content the running app writes to agent-tools.json. */
export function defaultToolsFile(version: string): ToolsFile {
  return toolsFileOf({ name: MCP_SERVER_NAME, version }, MCP_INSTRUCTIONS, TOOLS)
}
