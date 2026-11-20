import { ipcMain, type BrowserWindow } from 'electron'
import type { ToolResult } from '../../shared/agent/mcpProtocol'
import { state } from '../state'

/** Who is calling a tool: the MCP client's name and, for Agent panel runs, the run id. */
export interface CallMeta {
  client: string
  runId?: string
}

interface Pending {
  tool: string
  args: Record<string, unknown>
  meta: CallMeta
  resolve(r: ToolResult): void
  timer: ReturnType<typeof setTimeout>
  /** Handed to the page that is loaded now (sent again if that page goes away before it answers). */
  sent: boolean
}

const waiting = new Map<number, Pending>()
let seq = 0
let wired = false
/** The main window page whose bridge is ready (it said so after starting up), or null while it loads. */
let readyPage: number | null = null
const onReady: (() => void)[] = []

/** Whether the main window's page can take tool calls now. */
export function agentReady(): boolean {
  const w = state.win
  return readyPage !== null && !!w && !w.isDestroyed() && w.webContents.id === readyPage
}

/** Resolves true once the page can take tool calls (at once if it can now), false after `timeoutMs`. */
export function whenAgentReady(timeoutMs: number): Promise<boolean> {
  if (agentReady()) return Promise.resolve(true)
  return new Promise((resolve) => {
    const done = (ok: boolean): void => {
      clearTimeout(timer)
      const i = onReady.indexOf(fire)
      if (i >= 0) onReady.splice(i, 1)
      resolve(ok)
    }
    const fire = (): void => done(true)
    const timer = setTimeout(() => done(false), timeoutMs)
    onReady.push(fire)
  })
}

function deliver(id: number, p: Pending): void {
  const w = state.win
  if (!agentReady() || !w) return
  p.sent = true
  w.webContents.send('pb:agent.call', id, p.tool, p.args, p.meta)
}

/**
 * Listens for the page's answers and its "ready" (sent once its bridge is registered and the startup workspace is
 * open). Calls made before that wait here, then go out in order.
 */
export function wireAgentBridge(): void {
  if (wired) return
  wired = true
  ipcMain.on('pb:agent.result', (_e, id: number, result: ToolResult) => {
    const w = waiting.get(id)
    if (!w) return
    clearTimeout(w.timer)
    waiting.delete(id)
    w.resolve(result)
  })
  ipcMain.on('pb:agent.ready', (e) => {
    const w = state.win
    if (!w || w.isDestroyed() || e.sender.id !== w.webContents.id) return
    readyPage = e.sender.id
    for (const [id, p] of waiting) if (!p.sent) deliver(id, p)
    for (const f of onReady.splice(0)) f()
  })
}

/**
 * The page is going away (a reload, or its renderer crashed): it takes no calls until it says ready again, and the
 * calls it had not answered are sent again then.
 */
export function agentPageGone(): void {
  readyPage = null
  for (const p of waiting.values()) p.sent = false
}

/**
 * Watches the main window's page: a new document (a reload) or a crashed renderer resets its bridge. did-navigate, not
 * did-start-navigation: a link click that will-navigate cancels starts a navigation but never replaces the page.
 */
export function watchAgentPage(win: BrowserWindow): void {
  win.webContents.on('did-navigate', () => agentPageGone())
  win.webContents.on('render-process-gone', () => agentPageGone())
}

/**
 * Runs a tool in the renderer, which owns the boards: edits go through the store, so they are
 * undoable, autosaved and synced like any other edit. A call made while the page is still starting (or reloading)
 * waits for it; the whole call fails only after `timeoutMs`.
 */
export function callRenderer(tool: string, args: Record<string, unknown>, meta: CallMeta, timeoutMs = 60_000): Promise<ToolResult> {
  wireAgentBridge()
  const win = state.win
  if (!win || win.isDestroyed()) return Promise.resolve({ content: [{ type: 'text', text: 'RoadWorks has no window open.' }], isError: true })
  const id = ++seq
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      waiting.delete(id)
      resolve({ content: [{ type: 'text', text: `RoadWorks did not answer ${tool} within ${Math.round(timeoutMs / 1000)} s.` }], isError: true })
    }, timeoutMs)
    const p: Pending = { tool, args, meta, resolve, timer, sent: false }
    waiting.set(id, p)
    deliver(id, p)
  })
}
