import { app, ipcMain, Menu, protocol } from 'electron'
import { join } from 'path'
import { loadSettings, saveSettings } from './settings'
import { registerIpc } from './ipc'
import { createMainWindow, flushBeforeClose, onSecondInstance, sendCommand } from './window'
import { isPackageFile } from '../shared/packageFile'
import { state } from './state'
import { serveAsset } from './workspace/assetProtocol'
import { registerExtensions } from './extensions'
import { registerSwitcher } from './switcher'
import { suiteAiApps } from './launcher'
import { attachTrayBehaviour } from './tray'
import { serveLibrary } from './library/libProtocol'

// RoadWorks keeps its settings, encrypted keys, the library and agent connections in %APPDATA%\RoadWorks. Set before
// anything reads userData, and never over an explicit --user-data-dir (tests, or a copy started with a profile of its own).
if (!app.commandLine.hasSwitch('user-data-dir')) app.setPath('userData', join(app.getPath('appData'), 'RoadWorks'))

protocol.registerSchemesAsPrivileged([
  { scheme: 'pb-asset', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true } },
  { scheme: 'pb-lib', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } }
])

// BaseWorks quits RoadWorks gracefully before an update: RoadWorks.exe --quit. A running RoadWorks quits like the tray's
// Quit (onSecondInstance); with none running, that launch starts nothing at all.
const quitOnly = process.argv.includes('--quit')

if (process.env.RW_E2E !== '1' && !app.requestSingleInstanceLock({ hidden: process.argv.includes('--hidden'), quit: quitOnly })) {
  app.quit()
} else if (quitOnly) {
  app.exit(0)
} else {
  app.on('second-instance', (_e, argv, _cwd, data) => onSecondInstance(argv, data))

  app.whenReady().then(async () => {
    app.setAppUserModelId('io.github.therealcongo.roadworks')
    protocol.handle('pb-asset', (req) => {
      if (!state.store) return new Response(null, { status: 404 })
      return serveAsset(state.store.assets, req.url, req.headers.get('range'))
    })
    protocol.handle('pb-lib', (req) => serveLibrary(req.url))
    registerIpc()
    registerExtensions()
    registerSwitcher(ipcMain, async () => (await suiteAiApps()).suitePath)
    const settings = await loadSettings()
    const win = createMainWindow(settings.windowBounds ?? undefined)
    const remember = (): void => {
      if (win.isDestroyed() || win.isMinimized()) return
      const b = win.getNormalBounds()
      void saveSettings({ windowBounds: { x: b.x, y: b.y, width: b.width, height: b.height, maximized: win.isMaximized() } })
    }
    let t: ReturnType<typeof setTimeout> | null = null
    const later = (): void => {
      if (t) clearTimeout(t)
      t = setTimeout(remember, 600)
    }
    win.on('resize', later)
    win.on('move', later)
    win.on('maximize', remember)
    win.on('unmaximize', remember)
    if (app.isPackaged) Menu.setApplicationMenu(null)
    void attachTrayBehaviour()
    const file = process.argv.find((a) => isPackageFile(a))
    if (file) {
      state.openedFiles.add(file)
      win.webContents.once('did-finish-load', () => setTimeout(() => sendCommand('openPackage', file), 1500))
    }
  })

  let flushed = false
  app.on('before-quit', (e) => {
    state.quitting = true
    if (flushed) return
    e.preventDefault()
    void (async () => {
      if (!(await flushBeforeClose())) {
        state.quitting = false
        return
      }
      flushed = true
      app.quit()
    })()
  })

  app.on('window-all-closed', () => {
    if (!state.keepInTray) app.quit()
  })
}
