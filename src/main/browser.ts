import { ipcMain, session, WebContentsView } from 'electron'
import { state } from './state'

let view: WebContentsView | null = null

/**
 * Lets reference pages load inside browser nodes: strips frame-blocking headers from
 * sub-frame responses only. Top-level app navigation is unaffected.
 */
export function installFramePolicy(): void {
  session.defaultSession.webRequest.onHeadersReceived((details, cb) => {
    if (details.resourceType !== 'subFrame' || !details.responseHeaders) return cb({})
    const headers: Record<string, string[]> = {}
    for (const [k, v] of Object.entries(details.responseHeaders)) {
      const key = k.toLowerCase()
      if (key === 'x-frame-options') continue
      if (key === 'content-security-policy' || key === 'content-security-policy-report-only') {
        const kept = v.map((p) => p.split(';').filter((d) => !/^\s*frame-ancestors\b/i.test(d)).join(';')).filter((p) => p.trim())
        if (kept.length) headers[k] = kept
        continue
      }
      headers[k] = v
    }
    cb({ responseHeaders: headers })
  })
  // The app page loads from file://, so embedded players get no Referer and YouTube refuses them
  // ("Error 153"). Give embed requests an origin. Electron allows one listener per session: this is it.
  session.defaultSession.webRequest.onBeforeSendHeaders(
    { urls: ['*://*.youtube-nocookie.com/*', '*://*.youtube.com/*', '*://player.vimeo.com/*', '*://*.dailymotion.com/*', '*://streamable.com/*'] },
    (details, cb) => {
      const h = details.requestHeaders
      if (!h.Referer && !h.referer) h.Referer = EMBED_REFERRER
      cb({ requestHeaders: h })
    }
  )
}

/** The origin embedded video players see for RoadWorks. */
export const EMBED_REFERRER = 'https://planboard.app/'

function sendState(): void {
  if (!view || !state.win) return
  const wc = view.webContents
  state.win.webContents.send('pb:browser.state', {
    url: wc.getURL(),
    title: wc.getTitle(),
    canBack: wc.navigationHistory.canGoBack(),
    canForward: wc.navigationHistory.canGoForward(),
    loading: wc.isLoading()
  })
}

function ensureView(): WebContentsView {
  if (view && !view.webContents.isDestroyed()) return view
  view = new WebContentsView({ webPreferences: { partition: 'persist:browser', sandbox: true, contextIsolation: true } })
  const wc = view.webContents
  wc.setWindowOpenHandler(({ url }) => {
    void wc.loadURL(url)
    return { action: 'deny' }
  })
  for (const ev of ['did-navigate', 'did-navigate-in-page', 'page-title-updated', 'did-start-loading', 'did-stop-loading'] as const) {
    wc.on(ev as 'did-navigate', sendState)
  }
  return view
}

type Bounds = { x: number; y: number; width: number; height: number }
const round = (b: Bounds): Bounds => ({ x: Math.round(b.x), y: Math.round(b.y), width: Math.max(1, Math.round(b.width)), height: Math.max(1, Math.round(b.height)) })

export function registerBrowser(): void {
  installFramePolicy()
  ipcMain.handle('pb:browser.openPanel', async (_e, url: string, bounds: Bounds) => {
    const win = state.win
    if (!win) return
    const v = ensureView()
    if (!win.contentView.children.includes(v)) win.contentView.addChildView(v)
    v.setBounds(round(bounds))
    if (/^https?:\/\//i.test(url)) await v.webContents.loadURL(url).catch(() => {})
    sendState()
  })
  ipcMain.handle('pb:browser.setPanelBounds', (_e, bounds: Bounds | null) => {
    if (!view || !state.win) return
    if (!bounds) view.setVisible(false)
    else {
      view.setVisible(true)
      view.setBounds(round(bounds))
    }
  })
  ipcMain.handle('pb:browser.panelNavigate', async (_e, action: string, url?: string) => {
    if (!view) return
    const wc = view.webContents
    if (action === 'back' && wc.navigationHistory.canGoBack()) wc.navigationHistory.goBack()
    else if (action === 'forward' && wc.navigationHistory.canGoForward()) wc.navigationHistory.goForward()
    else if (action === 'reload') wc.reload()
    else if (action === 'go' && url) {
      const u = /^https?:\/\//i.test(url) ? url : /\s/.test(url) || !url.includes('.') ? 'https://duckduckgo.com/?q=' + encodeURIComponent(url) : 'https://' + url
      await wc.loadURL(u).catch(() => {})
    }
  })
  ipcMain.handle('pb:browser.closePanel', () => {
    if (view && state.win) state.win.contentView.removeChildView(view)
  })
  ipcMain.handle('pb:browser.capturePanel', async () => {
    if (!view) throw new Error('The browser panel is closed')
    const img = await view.webContents.capturePage()
    return new Uint8Array(img.toPNG())
  })
}
