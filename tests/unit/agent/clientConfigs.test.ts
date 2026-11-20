import { describe, it, expect } from 'vitest'
import { entryObject, tomlBlock, type ServerEntry } from '../../../src/shared/agent/clientConfigs'

// Review focus 3: Windows paths with spaces, backslashes and quotes must survive every format.
const entry: ServerEntry = {
  command: 'C:\\Users\\Alex Smith\\AppData\\Local\\Programs\\RoadWorks\\RoadWorks.exe',
  args: ['C:\\Users\\Alex Smith\\AppData\\Local\\Programs\\RoadWorks\\resources\\mcp\\roadworks-mcp.cjs'],
  env: {
    ELECTRON_RUN_AS_NODE: '1',
    ROADWORKS_AGENT_FILE: 'C:\\Users\\Alex Smith\\AppData\\Roaming\\RoadWorks\\agent.json',
    ROADWORKS_LAUNCH: JSON.stringify(['C:\\Users\\Alex Smith\\AppData\\Local\\Programs\\RoadWorks\\RoadWorks.exe', '--hidden'])
  }
}

describe('the copy-paste setup', () => {
  it('JSON: the entry as clients hold it, with env only when there is some', () => {
    expect(JSON.parse(JSON.stringify(entryObject(entry)))).toEqual(entry)
    expect(entryObject({ command: 'C:\\BaseWorks\\WorksConnector.exe', args: ['--app', 'roadworks'], env: {} })).toEqual({ command: 'C:\\BaseWorks\\WorksConnector.exe', args: ['--app', 'roadworks'] })
  })

  it("TOML: Codex's [mcp_servers.roadworks] table, with the timeouts, reading back to the same entry", () => {
    const block = tomlBlock(entry)
    const lines = block.split('\n')
    // The table itself, as BaseWorks writes it: no marker comments around it.
    expect(lines[0]).toBe('[mcp_servers.roadworks]')
    expect(block).not.toContain('#')
    expect(block).toContain('startup_timeout_sec = 30\ntool_timeout_sec = 180')
    // TOML basic strings with these escapes read the same as JSON strings.
    const value = (key: string): unknown => JSON.parse(lines.find((l) => l.startsWith(`${key} = `))!.slice(key.length + 3))
    expect(value('command')).toBe(entry.command)
    expect(value('args')).toEqual(entry.args)
    expect(lines).toContain('[mcp_servers.roadworks.env]')
    for (const [k, v] of Object.entries(entry.env)) expect(value(k)).toBe(v)
    // No env: no env table.
    expect(tomlBlock({ ...entry, env: {} })).not.toContain('.env]')
  })
})
