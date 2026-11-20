import { ipcMain } from 'electron'
import { registerReminders } from './reminders'
import { registerPackageIpc } from './pkgIpc'
import { applyTraySetting } from './tray'
import { registerBrowser } from './browser'
import { registerLibraryIpc } from './library/libraryIpc'
import { registerAgentIpc } from './agent/ipc'
import { registerRoadmapIpc } from './roadmap/ipc'
import { registerGithubIpc } from './github/ipc'
import { registerDistributionIpc } from './distribution/kits'

/** Registers IPC for feature modules (reminders, tray, packages, browser). */
export function registerExtensions(): void {
  registerReminders()
  registerPackageIpc()
  registerBrowser()
  registerLibraryIpc()
  registerAgentIpc()
  registerRoadmapIpc()
  registerGithubIpc()
  registerDistributionIpc()
  ipcMain.on('pb:app.trayChanged', (_e, on: boolean) => applyTraySetting(on))
}
