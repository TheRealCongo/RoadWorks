/**
 * RoadWorks' link to BaseWorks, the launcher that installs and updates the Works apps: a settings file beside the exe
 * (BaseWorks writes it when it installs RoadWorks) naming the work folder, the Works Connector and BaseWorks itself.
 * Everything here is optional: without the file RoadWorks works on its own. Pure helpers only; main reads the file.
 */

export const SETTINGS_FILE = 'RoadWorks.settings.json'

/** The fields BaseWorks writes to RoadWorks.settings.json. */
export interface LauncherSettingsFile {
  /** The RoadWorks work folder inside the user's Works folder (BaseWorks creates it). */
  DataFolder?: string
  /** Works Connector (WorksConnector.exe, shipped with BaseWorks): AI apps reach RoadWorks through it. */
  ConnectorPath?: string
  /** BaseWorks.exe: `--ai-apps` opens it on its AI APPS page, where AI apps are connected. */
  SuitePath?: string
  /** The AI apps connected to RoadWorks as BaseWorks last saw them, e.g. ["Claude Code", "Codex"]. */
  AiApps?: unknown
}

/** What Settings > Agents shows about AI apps, from BaseWorks' fields in the settings file. */
export interface AiAppsStatus {
  /** BaseWorks.exe, when the file names one that is there. */
  suitePath: string | null
  /** The AI apps connected to RoadWorks, as BaseWorks last saw them. */
  connected: string[]
  /** BaseWorks names Works Connector (it installed RoadWorks). */
  managed: boolean
}

/** BaseWorks' DataFolder from a settings file's text. Null unless it is an absolute path: C:\…, \\server\share\…, or /… on Linux. */
export function readDataFolder(text: string): string | null {
  return absolutePathIn(text, 'DataFolder')
}

/** BaseWorks' ConnectorPath (WorksConnector.exe) from a settings file's text, under the same rules as DataFolder. */
export function readConnectorPath(text: string): string | null {
  return absolutePathIn(text, 'ConnectorPath')
}

/**
 * BaseWorks' AI apps fields from a settings file's text: SuitePath under the same rules as DataFolder, and AiApps,
 * where anything but an array of names counts as none. Null when the file names neither ConnectorPath nor SuitePath.
 * Whether SuitePath is really there is for main to check.
 */
export function readAiApps(text: string): AiAppsStatus | null {
  const suitePath = absolutePathIn(text, 'SuitePath')
  const managed = readConnectorPath(text) !== null
  if (!suitePath && !managed) return null
  // It parsed above: one of the two fields was read from it.
  const apps = (JSON.parse(text.replace(/^\uFEFF/, '')) as LauncherSettingsFile).AiApps
  const connected = Array.isArray(apps) ? apps.filter((n): n is string => typeof n === 'string' && n.trim() !== '') : []
  return { suitePath, connected, managed }
}

function absolutePathIn(text: string, field: 'DataFolder' | 'ConnectorPath' | 'SuitePath'): string | null {
  let raw: LauncherSettingsFile | null
  try {
    raw = JSON.parse(text.replace(/^\uFEFF/, ''))
  } catch {
    return null
  }
  const v = raw?.[field]
  const p = typeof v === 'string' ? v.trim() : ''
  return /^(?:[A-Za-z]:[\\/]|[\\/]{2}[^\\/]+[\\/][^\\/]+|\/(?!\/))/.test(p) ? p : null
}
