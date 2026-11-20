/**
 * Build step (npm run default-tools, part of npm run build): writes resources/mcp/agent-tools.default.json from
 * RoadWorks' tool definitions and package.json's version. electron-builder ships resources/mcp with the app.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'fs'
import { join } from 'path'
import { DEFAULT_TOOLS_FILE, defaultToolsFile } from '../src/shared/agent/defaultTools'

const version: string = JSON.parse(readFileSync('package.json', 'utf8')).version
const dir = join('resources', 'mcp')
mkdirSync(dir, { recursive: true })
const file = defaultToolsFile(version)
writeFileSync(join(dir, DEFAULT_TOOLS_FILE), JSON.stringify(file, null, 1))
console.log(`wrote ${join(dir, DEFAULT_TOOLS_FILE)} (${file.tools.length} tools, version ${version})`)
