import { describe, expect, it } from 'vitest'
import { readDataFolder } from '../../../src/shared/launcher'

describe('launcher settings file', () => {
  it("reads BaseWorks' DataFolder, absolute paths only", () => {
    const file = { ManagedBy: 'BaseWorks', DataFolder: 'D:\\Somewhere\\Works\\RoadWorks' }
    expect(readDataFolder(JSON.stringify(file))).toBe('D:\\Somewhere\\Works\\RoadWorks')
    expect(readDataFolder(JSON.stringify({ DataFolder: 'C:/Users/me/Works/RoadWorks' }))).toBe('C:/Users/me/Works/RoadWorks')
    expect(readDataFolder(JSON.stringify({ DataFolder: '  E:\\Plans  ' }))).toBe('E:\\Plans')
    expect(readDataFolder('\uFEFF' + JSON.stringify({ DataFolder: '\\\\nas\\share\\RoadWorks' }))).toBe('\\\\nas\\share\\RoadWorks')
    expect(readDataFolder(JSON.stringify({ DataFolder: '/home/me/RoadWorks' }))).toBe('/home/me/RoadWorks')
    for (const bad of ['', '   ', 'RoadWorks', '.\\Plans', '..\\Plans', 'C:', 'C:Plans', '\\Plans', '\\\\nas', 42, null]) {
      expect(readDataFolder(JSON.stringify({ DataFolder: bad }))).toBeNull()
    }
    expect(readDataFolder(JSON.stringify(file).replace('DataFolder', 'dataFolder'))).toBeNull()
    expect(readDataFolder('{"ManagedBy":"BaseWorks"}')).toBeNull()
    expect(readDataFolder('null')).toBeNull()
    expect(readDataFolder('not json')).toBeNull()
  })
})
