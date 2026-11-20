import { app } from 'electron'
import { promises as fsp } from 'fs'
import { userInfo } from 'os'
import { join } from 'path'
import { AppSettings, DEFAULT_SETTINGS, PROFILE_COLORS, Profile } from '../shared/api'
import { newId } from '../shared/ids'
import { writeAtomic } from './workspace/fsAtomic'

let cache: AppSettings | null = null

function file(): string {
  return join(app.getPath('userData'), 'settings.json')
}

export async function loadSettings(): Promise<AppSettings> {
  if (cache) return cache
  try {
    const raw = JSON.parse(await fsp.readFile(file(), 'utf8'))
    cache = { ...DEFAULT_SETTINGS, ...(typeof raw === 'object' && raw ? raw : {}) }
  } catch {
    // A new profile has no version recorded (lastSeenVersion null): its first open shows the welcome tour.
    cache = { ...DEFAULT_SETTINGS }
  }
  if (!cache!.profile?.clientId) {
    cache!.profile = firstProfile(cache!.profile)
    await saveSettings({ profile: cache!.profile }).catch(() => {})
  }
  return cache!
}

/** Gives this install a stable client id and a starting name and color. */
export function firstProfile(cur?: Partial<Profile>): Profile {
  let name = cur?.name ?? ''
  if (!name) {
    try {
      name = userInfo().username
    } catch {
      name = ''
    }
  }
  const clientId = newId()
  const color = cur?.color || PROFILE_COLORS[clientId.charCodeAt(0) % PROFILE_COLORS.length]
  return { clientId, name: name || 'Me', color }
}

let chain: Promise<void> = Promise.resolve()

export async function saveSettings(patch: Partial<AppSettings>): Promise<AppSettings> {
  const cur = await loadSettings()
  cache = { ...cur, ...patch }
  const snapshot = JSON.stringify(cache, null, 2)
  // Serialise writes so two saves never race on settings.json.tmp.
  chain = chain.catch(() => {}).then(() => writeAtomic(file(), snapshot))
  await chain
  return cache
}

/** Adds a workspace to the recent list. Never fails the caller: settings are a convenience. */
export async function rememberWorkspace(root: string): Promise<void> {
  try {
    const s = await loadSettings()
    const recent = [root, ...s.recent.filter((r) => r.toLowerCase() !== root.toLowerCase())].slice(0, 10)
    await saveSettings({ recent, lastWorkspace: root })
  } catch {
    /* ignore */
  }
}
