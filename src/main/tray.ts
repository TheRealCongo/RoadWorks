import { Menu, nativeImage, Tray } from 'electron'
import { loadSettings } from './settings'
import { state } from './state'
import { appIconPath, quitApp, sendCommand } from './window'

let tray: Tray | null = null

function ensureTray(): void {
  // Test runs keep everything off the desktop, the tray icon included (close-to-tray still applies).
  if (tray || process.env.RW_E2E === '1') return
  const icon = nativeImage.createFromPath(appIconPath()).resize({ width: 16, height: 16 })
  tray = new Tray(icon)
  tray.setToolTip('RoadWorks')
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'Open RoadWorks', click: () => sendCommand('show') },
      { label: 'Quick add task', click: () => sendCommand('quickAddTask') },
      { type: 'separator' },
      { label: 'Quit', click: () => quitApp() }
    ])
  )
  tray.on('click', () => sendCommand('show'))
}

/** Closing the window hides it to the tray when the setting is on. */
export async function attachTrayBehaviour(): Promise<void> {
  const s = await loadSettings()
  state.keepInTray = s.closeToTray
  // Started hidden (with Windows): the tray is the only way back to the window.
  if (s.closeToTray || process.argv.includes('--hidden')) {
    state.keepInTray = true
    ensureTray()
  }
}

export function applyTraySetting(on: boolean): void {
  state.keepInTray = on
  if (on) ensureTray()
  else if (tray) {
    tray.destroy()
    tray = null
  }
}
