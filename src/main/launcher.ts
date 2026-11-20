import { app } from 'electron'
import { spawn } from 'child_process'
import { promises as fsp } from 'fs'
import { dirname, join } from 'path'
import { SETTINGS_FILE, readAiApps, readConnectorPath, readDataFolder, type AiAppsStatus } from '../shared/launcher'

/** Where the settings file may sit: beside RoadWorks.exe (BaseWorks puts it there), or in RoadWorks' user data folder. */
function settingsCandidates(): string[] {
  return [join(dirname(app.getPath('exe')), SETTINGS_FILE), join(app.getPath('userData'), SETTINGS_FILE)]
}

let dataFolder: Promise<string | null> | null = null

/** BaseWorks' DataFolder: the user's RoadWorks work folder, from the first settings file that names one. Null without BaseWorks. Read once. */
export function suiteDataFolder(): Promise<string | null> {
  dataFolder ??= fromSettingsFiles(readDataFolder)
  return dataFolder
}

/**
 * BaseWorks' ConnectorPath (WorksConnector.exe): when there is one, AI apps reach RoadWorks through it
 * (BaseWorks writes that entry; Settings > Agents' copy-paste setup shows it). Null without it, e.g. a development
 * or source run. Read every time.
 */
export function suiteConnectorPath(): Promise<string | null> {
  return fromSettingsFiles(readConnectorPath)
}

/**
 * The AI apps BaseWorks connected to RoadWorks, and BaseWorks.exe to change that, from the first settings file BaseWorks
 * wrote them to. A SuitePath that isn't there counts as none. Read every time: BaseWorks rewrites the file at its start,
 * install, Connect and Remove, while RoadWorks runs.
 */
export async function suiteAiApps(): Promise<AiAppsStatus> {
  const found = await fromSettingsFiles(readAiApps)
  if (!found) return { suitePath: null, connected: [], managed: false }
  const there = found.suitePath ? await fsp.stat(found.suitePath).then((s) => s.isFile(), () => false) : false
  return { ...found, suitePath: there ? found.suitePath : null }
}

/** Opens BaseWorks on its AI APPS page, on its own (no shell, not tied to RoadWorks). */
export async function openSuiteAiApps(): Promise<void> {
  const { suitePath } = await suiteAiApps()
  if (!suitePath) throw new Error('BaseWorks was not found.')
  await new Promise<void>((resolve, reject) => {
    const child = spawn(suitePath, ['--ai-apps'], { detached: true, stdio: 'ignore' })
    child.once('error', reject)
    child.once('spawn', () => {
      child.unref()
      resolve()
    })
  })
}

/** The first value `read` finds in the settings files, in their search order. */
async function fromSettingsFiles<T>(read: (text: string) => T | null): Promise<T | null> {
  for (const file of settingsCandidates()) {
    try {
      const v = read(await fsp.readFile(file, 'utf8'))
      if (v) return v
    } catch {
      // not there
    }
  }
  return null
}
