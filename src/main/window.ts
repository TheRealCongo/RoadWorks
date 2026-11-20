import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron'
import type { FlushResult } from '../shared/api'
import { join } from 'path'
import { state } from './state'
import { isPackageFile } from '../shared/packageFile'
import { attachEditMenu } from './contextMenu'
import { flushThreadsRead } from './threadsRead'
import { watchAgentPage } from './agent/bridge'

let flushResolve: ((r: FlushResult) => void) | null = null

export function createMainWindow(bounds?: { x?: number; y?: number; width: number; height: number; maximized?: boolean }): BrowserWindow {
  // E2E runs keep the window off the desktop: shown (so it keeps painting for clicks, typing and screenshots) but
  // off every monitor, without a taskbar button, and never activated. A hidden window gets almost no frames.
  const e2e = process.env.RW_E2E === '1'
  const win = new BrowserWindow({
    width: bounds?.width ?? 1440,
    height: bounds?.height ?? 920,
    ...(bounds?.x !== undefined && bounds?.y !== undefined ? { x: bounds.x, y: bounds.y } : {}),
    ...(e2e ? { x: -10000, y: -10000, type: 'toolbar', focusable: false } : {}),
    minWidth: 900,
    minHeight: 600,
    title: 'RoadWorks',
    backgroundColor: '#171c21',
    show: false,
    autoHideMenuBar: true,
    icon: appIconPath(),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: true,
      webviewTag: false,
      backgroundThrottling: !e2e
    }
  })
  state.win = win
  attachEditMenu(win)
  win.once('ready-to-show', () => {
    if (e2e) return win.showInactive()
    if (process.argv.includes('--hidden')) {
      // Started hidden (an AI app's connector, or with Windows): maximize() would show the window. Maximize it when
      // it is first shown instead (the tray's Open, or a start without --hidden).
      if (bounds?.maximized) win.once('show', () => win.maximize())
      return
    }
    if (bounds?.maximized) win.maximize()
    win.show()
  })
  watchAgentPage(win)
  // Links never navigate the app window.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (e, url) => {
    const dev = process.env['ELECTRON_RENDERER_URL']
    if (dev && url.startsWith(dev)) return
    e.preventDefault()
    if (/^https?:/i.test(url)) void shell.openExternal(url)
  })
  win.webContents.on('render-process-gone', (_e, details) => {
    if (details.reason !== 'clean-exit' && !state.quitting) win.reload()
  })
  if (process.env['ELECTRON_RENDERER_URL']) void win.loadURL(process.env['ELECTRON_RENDERER_URL'])
  else void win.loadFile(join(__dirname, '../renderer/index.html'))
  // Save pending edits before the renderer goes away; with "keep in tray" just hide.
  let saved = false
  win.on('close', (e) => {
    if (state.keepInTray && !state.quitting) {
      e.preventDefault()
      win.hide()
      void requestFlush()
      return
    }
    if (saved) return
    e.preventDefault()
    void (async () => {
      if (!(await flushBeforeClose())) {
        state.quitting = false
        return
      }
      saved = true
      if (!win.isDestroyed()) win.close()
    })()
  })
  win.on('closed', () => {
    if (state.win === win) state.win = null
  })
  return win
}

ipcMain.on('pb:app.flushDone', (_e, r: FlushResult | undefined) => {
  flushResolve?.(r ?? { ok: true, error: null, unsaved: [] })
  flushResolve = null
})

const OK: FlushResult = { ok: true, error: null, unsaved: [] }

/** Asks the renderer to save pending edits; resolves with the result (or OK after 6 s of silence). */
export function requestFlush(): Promise<FlushResult> {
  const w = state.win
  if (!w || w.isDestroyed()) return Promise.resolve(OK)
  return new Promise<FlushResult>((resolve) => {
    const timer = setTimeout(() => {
      flushResolve = null
      resolve(OK)
    }, 6000)
    flushResolve = (r) => {
      clearTimeout(timer)
      resolve(r)
    }
    w.webContents.send('pb:app.flush')
  })
}

/**
 * Saves before closing. If something could not be written, asks: retry, close anyway, or keep
 * the app open. Resolves true when it is safe (or accepted) to close.
 */
export async function flushBeforeClose(): Promise<boolean> {
  for (;;) {
    const r = await requestFlush()
    await state.store?.drain()
    await flushThreadsRead()
    if (r.ok) return true
    const w = state.win && !state.win.isDestroyed() ? state.win : undefined
    const opts: Electron.MessageBoxOptions = {
      type: 'warning',
      title: 'RoadWorks',
      message: 'Some changes could not be saved',
      detail: `${r.unsaved.length ? 'Boards: ' + r.unsaved.join(', ') + '\n' : ''}${r.error ?? ''}\n\nThe workspace folder may be locked by OneDrive, antivirus or another program.`,
      buttons: ['Try again', 'Close without saving', 'Keep RoadWorks open'],
      defaultId: 0,
      cancelId: 2,
      noLink: true
    }
    const { response } = w ? await dialog.showMessageBox(w, opts) : await dialog.showMessageBox(opts)
    if (response === 1) return true
    if (response === 2) return false
  }
}

/**
 * RoadWorks was started again while running. --quit (BaseWorks, before an update) quits it like the tray's Quit.
 * Otherwise: open the .roadworks or .planboard file it was given, or bring the window up, except for a hidden start (--hidden: an AI
 * app's connector, or starting with Windows), which never shows or raises the window. `data` is the second launch's
 * requestSingleInstanceLock data, which Chromium can't reorder or drop like argv.
 */
export function onSecondInstance(argv: string[], data?: unknown): void {
  const d = data as { hidden?: unknown; quit?: unknown } | undefined
  if (argv.includes('--quit') || d?.quit === true) return quitApp()
  const file = argv.find((a) => isPackageFile(a))
  if (file) {
    state.openedFiles.add(file)
    sendCommand('openPackage', file)
  } else if (!argv.includes('--hidden') && d?.hidden !== true) sendCommand('show')
}

/** Quits for real, as the tray menu's Quit does: close-to-tray is ignored, and before-quit saves everything first. */
export function quitApp(): void {
  state.keepInTray = false
  app.quit()
}

export function sendCommand(cmd: string, arg?: string): void {
  const w = state.win
  if (!w || w.isDestroyed()) return
  if (w.isMinimized()) w.restore()
  w.show()
  w.focus()
  w.webContents.send('pb:app.command', cmd, arg)
}

export function appIconPath(): string {
  return app.isPackaged ? join(process.resourcesPath, 'icon.png') : join(__dirname, '../../resources/icon.png')
}
