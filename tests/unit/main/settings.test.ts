import { describe, it, expect, vi } from 'vitest'
import { readFileSync } from 'fs'
import { join } from 'path'
import { loadSettings, saveSettings } from '../../../src/main/settings'
import { tmpRoot } from './tmp'

const userData = tmpRoot()
vi.mock('electron', () => ({ app: { getPath: () => userData } }))

describe('a new profile', () => {
  it('has no version recorded, so its first open shows the welcome tour; finishing or skipping records one', async () => {
    const s = await loadSettings()
    expect(s.lastSeenVersion).toBeNull()
    const file = join(userData, 'settings.json')
    expect(JSON.parse(readFileSync(file, 'utf8')).lastSeenVersion).toBeNull()
    await saveSettings({ lastSeenVersion: '2.2.0' })
    expect(JSON.parse(readFileSync(file, 'utf8')).lastSeenVersion).toBe('2.2.0')
  })
})
