import { describe, it, expect, vi, beforeEach } from 'vitest'

/** app.quit: what the tray's Quit calls (before-quit then saves everything). */
const quit = vi.hoisted(() => vi.fn())

vi.mock('electron', () => ({
  app: { isPackaged: false, getPath: () => '', getVersion: () => '0.0.0', quit },
  ipcMain: { on() {} },
  BrowserWindow: class {},
  Menu: {},
  dialog: {},
  shell: {}
}))

const { onSecondInstance } = await import('../../../src/main/window')
const { state } = await import('../../../src/main/state')

/** The user's window: records what a second launch does to it. */
const did: string[] = []
const win = {
  isDestroyed: () => false,
  isMinimized: () => true,
  restore: () => did.push('restore'),
  show: () => did.push('show'),
  focus: () => did.push('focus'),
  webContents: { send: (_ch: string, cmd: string, arg?: string) => did.push(`command ${cmd}${arg ? ' ' + arg : ''}`) }
}

beforeEach(() => {
  did.length = 0
  quit.mockClear()
  state.win = win as never
  state.keepInTray = false
})

describe('RoadWorks.exe --quit (BaseWorks, before an update)', () => {
  it('quits the running Planner even with close-to-tray on, without showing or raising its window', () => {
    state.keepInTray = true
    onSecondInstance(['C:\\RoadWorks\\RoadWorks.exe', '--quit'], { hidden: false, quit: true })
    expect(state.keepInTray).toBe(false)
    expect(quit).toHaveBeenCalledTimes(1)
    expect(did).toEqual([])
  })

  it('goes by the lock data when Chromium drops the argument', () => {
    state.keepInTray = true
    onSecondInstance(['C:\\RoadWorks\\RoadWorks.exe'], { quit: true })
    expect(quit).toHaveBeenCalledTimes(1)
    expect(did).toEqual([])
  })

  it('is the same quit as the tray menu', async () => {
    const { quitApp } = await import('../../../src/main/window')
    state.keepInTray = true
    quitApp()
    expect(state.keepInTray).toBe(false)
    expect(quit).toHaveBeenCalledTimes(1)
  })
})

describe('a second launch while Planner runs', () => {
  it('brings the window up for a normal start', () => {
    onSecondInstance(['C:\\RoadWorks\\RoadWorks.exe'], {})
    expect(did).toEqual(['restore', 'show', 'focus', 'command show'])
  })

  it('never shows or raises it for a hidden start (an AI connector, or starting with Windows)', () => {
    onSecondInstance(['C:\\RoadWorks\\RoadWorks.exe', '--hidden'], { hidden: true })
    // Chromium may reorder or drop argv; the lock's data still says hidden.
    onSecondInstance(['C:\\RoadWorks\\RoadWorks.exe', '--original-process-start-time=1'], { hidden: true })
    onSecondInstance(['--original-process-start-time=1', 'C:\\RoadWorks\\RoadWorks.exe', '--hidden'], undefined)
    expect(did).toEqual([])
  })

  it('opens a .roadworks file it was given, and still a .planboard one', () => {
    onSecondInstance(['C:\\RoadWorks\\RoadWorks.exe', 'D:\\Boards\\Ops.roadworks'], {})
    expect(did).toEqual(['restore', 'show', 'focus', 'command openPackage D:\\Boards\\Ops.roadworks'])
    did.length = 0
    onSecondInstance(['C:\\RoadWorks\\RoadWorks.exe', 'D:\\Boards\\Ops.planboard'], {})
    expect(did).toEqual(['restore', 'show', 'focus', 'command openPackage D:\\Boards\\Ops.planboard'])
  })
})
