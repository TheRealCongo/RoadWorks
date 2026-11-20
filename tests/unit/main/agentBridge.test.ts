import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// ipcMain, as main sees it: the page's messages are delivered by calling these handlers.
const handlers = vi.hoisted(() => new Map<string, (e: { sender: { id: number } }, ...a: unknown[]) => void>())

/** A main window: records what it sends to its page, and the events a test can fire. */
const created = vi.hoisted(() => [] as FakeWin[])
type Handlers = Map<string, ((...a: unknown[]) => void)[]>
interface FakeWin {
  opts: Record<string, unknown>
  events: Handlers
  did: string[]
  webContents: { id: number; events: Handlers; sent: unknown[][] }
}

/** Fires every handler registered for an event. */
function fire(target: { events: Handlers }, ev: string, ...a: unknown[]): void {
  const fns = target.events.get(ev)
  if (!fns?.length) throw new Error(`no handler for ${ev}`)
  for (const fn of fns) fn(...a)
}

vi.mock('electron', () => {
  const add = (m: Map<string, ((...a: unknown[]) => void)[]>, ev: string, fn: (...a: unknown[]) => void): void => void m.set(ev, [...(m.get(ev) ?? []), fn])
  class BrowserWindow {
    opts: Record<string, unknown>
    events = new Map<string, ((...a: unknown[]) => void)[]>()
    did: string[] = []
    webContents = {
      id: 100 + created.length,
      events: new Map<string, ((...a: unknown[]) => void)[]>(),
      sent: [] as unknown[][],
      on(ev: string, fn: (...a: unknown[]) => void) {
        add(this.events, ev, fn)
      },
      setWindowOpenHandler() {},
      send(...a: unknown[]) {
        this.sent.push(a)
      }
    }
    constructor(opts: Record<string, unknown>) {
      this.opts = opts
      created.push(this as unknown as FakeWin)
    }
    on(ev: string, fn: (...a: unknown[]) => void) {
      add(this.events, ev, fn)
    }
    once(ev: string, fn: (...a: unknown[]) => void) {
      const once = (...a: unknown[]): void => {
        this.events.set(ev, (this.events.get(ev) ?? []).filter((f) => f !== once))
        fn(...a)
      }
      add(this.events, ev, once)
    }
    isDestroyed() {
      return false
    }
    maximize() {
      this.did.push('maximize')
    }
    show() {
      this.did.push('show')
      for (const f of this.events.get('show') ?? []) f()
    }
    reload() {
      this.did.push('reload')
    }
    showInactive() {
      this.did.push('showInactive')
    }
    loadFile() {
      return Promise.resolve()
    }
  }
  return {
    app: { isPackaged: false, getPath: () => '', getVersion: () => '2.2.3', quit() {} },
    ipcMain: { on: (ch: string, fn: (e: { sender: { id: number } }, ...a: unknown[]) => void) => void handlers.set(ch, fn) },
    BrowserWindow,
    Menu: {},
    dialog: {},
    shell: {}
  }
})

const bridge = await import('../../../src/main/agent/bridge')
const { createMainWindow } = await import('../../../src/main/window')
const { state } = await import('../../../src/main/state')

const page = (win: FakeWin, ch: string, ...a: unknown[]): void => handlers.get(ch)!({ sender: { id: win.webContents.id } }, ...a)
const meta = { client: 'Claude Code' }

describe('tool calls while Planner is still starting', () => {
  let win: FakeWin
  beforeEach(() => {
    win = createMainWindow() as unknown as FakeWin
    bridge.wireAgentBridge()
    bridge.agentPageGone()
  })

  it('waits for the page to say it is ready, then delivers the call, which is answered', async () => {
    const answer = bridge.callRenderer('list_boards', {}, meta)
    expect(win.webContents.sent).toEqual([])
    expect(bridge.agentReady()).toBe(false)
    page(win, 'pb:agent.ready')
    expect(bridge.agentReady()).toBe(true)
    expect(win.webContents.sent).toEqual([['pb:agent.call', expect.any(Number), 'list_boards', {}, meta]])
    const id = win.webContents.sent[0][1]
    page(win, 'pb:agent.result', id, { content: [{ type: 'text', text: 'boards' }] })
    expect(await answer).toEqual({ content: [{ type: 'text', text: 'boards' }] })
  })

  it('sends at once when the page is ready', async () => {
    page(win, 'pb:agent.ready')
    const answer = bridge.callRenderer('get_context', {}, meta)
    expect(win.webContents.sent).toHaveLength(1)
    page(win, 'pb:agent.result', win.webContents.sent[0][1], { content: [] })
    await answer
  })

  it('a reload: the call the old page had is sent again once the new page is ready, and answered once', async () => {
    page(win, 'pb:agent.ready')
    const answer = bridge.callRenderer('add_nodes', { nodes: [] }, meta)
    expect(win.webContents.sent).toHaveLength(1)
    // The window loads a new document (did-navigate): the old page's bridge is gone.
    fire(win.webContents, 'did-navigate')
    expect(bridge.agentReady()).toBe(false)
    const list = bridge.callRenderer('list_boards', {}, meta)
    expect(win.webContents.sent).toHaveLength(1)
    page(win, 'pb:agent.ready')
    expect(win.webContents.sent.map((s) => s[2])).toEqual(['add_nodes', 'add_nodes', 'list_boards'])
    const id = win.webContents.sent[1][1]
    page(win, 'pb:agent.result', id, { content: [{ type: 'text', text: 'added' }] })
    page(win, 'pb:agent.result', id, { content: [{ type: 'text', text: 'late duplicate' }] })
    expect(await answer).toEqual({ content: [{ type: 'text', text: 'added' }] })
    page(win, 'pb:agent.result', win.webContents.sent[2][1], { content: [] })
    await list
  })

  it('a crashed renderer resets the bridge the same way', () => {
    page(win, 'pb:agent.ready')
    fire(win.webContents, 'render-process-gone', {}, { reason: 'crashed' })
    expect(bridge.agentReady()).toBe(false)
  })

  it("ignores 'ready' from any page but the main window's (e.g. a hidden render window)", async () => {
    const call = bridge.callRenderer('list_boards', {}, meta, 30)
    handlers.get('pb:agent.ready')!({ sender: { id: 999 } })
    expect(bridge.agentReady()).toBe(false)
    expect(win.webContents.sent).toEqual([])
    expect((await call).isError).toBe(true)
  })

  it('fails a call only when the page never becomes ready in time', async () => {
    const r = await bridge.callRenderer('list_boards', {}, meta, 50)
    expect(r).toEqual({ content: [{ type: 'text', text: 'RoadWorks did not answer list_boards within 0 s.' }], isError: true })
    expect(win.webContents.sent).toEqual([])
  })

  it('whenAgentReady: true once ready, false after its time', async () => {
    expect(await bridge.whenAgentReady(30)).toBe(false)
    const ready = bridge.whenAgentReady(5000)
    page(win, 'pb:agent.ready')
    expect(await ready).toBe(true)
    expect(await bridge.whenAgentReady(0)).toBe(true)
  })
})

describe('a hidden start with saved maximized bounds', () => {
  const argv = process.argv
  afterEach(() => {
    process.argv = argv
  })

  it('does not maximize (which would show the window) until the window is first shown', () => {
    process.argv = [...argv, '--hidden']
    const win = createMainWindow({ x: 10, y: 10, width: 1600, height: 900, maximized: true }) as unknown as FakeWin
    fire(win, 'ready-to-show')
    expect(win.did).toEqual([])
    // Later the user opens it from the tray (or starts Planner normally): shown, then maximized.
    ;(win as unknown as { show(): void }).show()
    expect(win.did).toEqual(['show', 'maximize'])
    expect(state.win).toBe(win)
  })

  it('a normal start still maximizes and shows', () => {
    const win = createMainWindow({ x: 10, y: 10, width: 1600, height: 900, maximized: true }) as unknown as FakeWin
    fire(win, 'ready-to-show')
    expect(win.did).toEqual(['maximize', 'show'])
  })
})
