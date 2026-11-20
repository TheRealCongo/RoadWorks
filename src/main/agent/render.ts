import { BrowserWindow, ipcMain } from 'electron'
import { join } from 'path'
import type { Board } from '../../shared/model'

export interface Region {
  x: number
  y: number
  w: number
  h: number
}

/** Boards the window shows only through `board`'s board links (portals), and which boards are archived. */
export interface RenderLinks {
  linked: Board[]
  archived: string[]
}

let busy: Promise<unknown> = Promise.resolve()

/**
 * Renders part of a board in a hidden window (the user's view never moves): loads the app in
 * render mode, hands it the board and the region, waits for images, then captures a PNG whose
 * long side is maxSize.
 */
export function renderRegion(board: Board, region: Region, maxSize: number, links?: RenderLinks): Promise<Buffer> {
  const job = busy.then(() => doRender(board, region, maxSize, links))
  busy = job.catch(() => {})
  return job
}

async function doRender(board: Board, region: Region, maxSize: number, links?: RenderLinks): Promise<Buffer> {
  const pad = 24
  const r = { x: region.x - pad, y: region.y - pad, w: Math.max(40, region.w + pad * 2), h: Math.max(40, region.h + pad * 2) }
  const k = maxSize / Math.max(r.w, r.h)
  const width = Math.max(64, Math.round(r.w * k))
  const height = Math.max(64, Math.round(r.h * k))
  const win = new BrowserWindow({
    show: false,
    width,
    height,
    useContentSize: true,
    frame: false,
    paintWhenInitiallyHidden: true,
    backgroundColor: '#171c21',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      offscreen: true
    }
  })
  // Compare by id and always unhook: a render that fails or is cut short (the app closing) must not leave a
  // listener that later touches its destroyed window when the next render reports ready.
  const id = win.webContents.id
  let onReady: ((e: Electron.IpcMainEvent) => void) | null = null
  let timer: ReturnType<typeof setTimeout> | null = null
  try {
    const ready = new Promise<void>((resolve, reject) => {
      timer = setTimeout(() => reject(new Error('render timed out')), 30_000)
      onReady = (e) => {
        if (e.sender.id === id) resolve()
      }
      ipcMain.on('pb:render.ready', onReady)
    })
    ready.catch(() => undefined) // if loading fails first, that error is the one reported
    const url = process.env.ELECTRON_RENDERER_URL
    if (url) await win.loadURL(url + '#render')
    else await win.loadFile(join(__dirname, '../renderer/index.html'), { hash: 'render' })
    win.webContents.send('pb:render.board', { board, ...links, viewport: { x: -r.x * k, y: -r.y * k, zoom: k }, size: { width, height } })
    await ready
    const img = await win.webContents.capturePage({ x: 0, y: 0, width, height })
    return img.toPNG()
  } finally {
    if (timer) clearTimeout(timer)
    if (onReady) ipcMain.off('pb:render.ready', onReady)
    if (!win.isDestroyed()) win.destroy()
  }
}
