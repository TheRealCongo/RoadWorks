import { test, expect } from '@playwright/test'
import { readFileSync, writeFileSync } from 'fs'
import { join } from 'path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { launch, createWorkspace, workspaceDir, boardJson, tmpDir } from './helpers'

const SHIM = join(__dirname, '../../resources/mcp/roadworks-mcp.cjs')

test('render and the template preview draw board links as the app shows them, and "Board deleted" only for a board that is gone', async () => {
  const { app, page, userData } = await launch()
  await createWorkspace(page, workspaceDir(), 'Links')
  const agentFile = join(userData, 'agent.json')
  await expect.poll(() => { try { return JSON.parse(readFileSync(agentFile, 'utf8')).port } catch { return 0 } }).toBeGreaterThan(0)
  const client = new Client({ name: 'claude-code', version: '1.0.0' })
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [SHIM], env: { ...process.env, ROADWORKS_AGENT_FILE: agentFile, ROADWORKS_LAUNCH: '[]' } as Record<string, string>, stderr: 'pipe' }))
  const text = (r: any) => JSON.parse(r.content.find((c: any) => c.type === 'text').text)

  // Root: a link to "Recon plan" (three cards and a board of its own), one to an archived board, one to a board that is gone.
  const recon = text(await client.callTool({ name: 'create_board', arguments: { title: 'Recon plan' } })).board_id
  await client.callTool({ name: 'add_nodes', arguments: { board_id: recon, nodes: [{ type: 'sticky', text: 'a', color: '#e5605a' }, { type: 'sticky', text: 'b' }] } })
  await client.callTool({ name: 'create_board', arguments: { title: 'Routes', parent_id: recon } })
  const old = text(await client.callTool({ name: 'create_board', arguments: { title: 'Old plan' } })).board_id
  await page.evaluate((id) => (window as any).__planboard.workspace.getState().archiveBoard(id), old)
  await client.callTool({ name: 'add_nodes', arguments: { nodes: [{ type: 'board', data: { boardId: 'gone' }, x: 0, y: 400 }] } })

  // What the hidden render window shows, read just before it is captured.
  await app.evaluate(({ app: a }) => {
    const g = globalThis as any
    g.__portals = []
    a.on('browser-window-created', (_e, win) => {
      const capture = win.webContents.capturePage.bind(win.webContents)
      win.webContents.capturePage = (async (...args: any[]) => {
        g.__portals.push(await win.webContents.executeJavaScript(`[...document.querySelectorAll('.pb-portal')].map((p) => ({ text: p.innerText.replace(/\\s+/g, ' ').trim(), mini: p.querySelectorAll('.pb-portal-mini span').length }))`))
        return (capture as any)(...args)
      }) as any
    })
  })
  const shot: any = await client.callTool({ name: 'render', arguments: { max_size: 800 } })
  expect(shot.content.find((c: any) => c.type === 'image').mimeType).toBe('image/png')
  const portals = (await app.evaluate(() => (globalThis as any).__portals)).at(-1)
  expect(portals).toEqual(
    expect.arrayContaining([
      { text: 'Recon plan 3 items, 1 board', mini: 3 },
      { text: 'Old plan Empty, archived', mini: 0 },
      { text: 'Board deleted', mini: 0 }
    ])
  )
  expect(portals).toHaveLength(3)

  // The "Save board as template" preview draws them too. A template keeps no board archived, so it doesn't say so.
  const thumb = await page.evaluate(() => {
    const s = (window as any).__planboard.workspace.getState()
    return (window as any).pb.pkg.boardThumb(s.currentBoardId, Object.values(s.boards))
  })
  expect(thumb).toMatch(/^data:image\/png;base64,/)
  const preview = (await app.evaluate(() => (globalThis as any).__portals)).at(-1)
  expect(preview).toEqual(
    expect.arrayContaining([
      { text: 'Recon plan 3 items, 1 board', mini: 3 },
      { text: 'Old plan Empty', mini: 0 },
      { text: 'Board deleted', mini: 0 }
    ])
  )
  expect(preview).toHaveLength(3)
  await client.close()
  await app.close()
})

test('an MCP client draws on the board through the stdio shim', async () => {
  test.setTimeout(120_000)
  const { app, page, userData } = await launch()
  await createWorkspace(page, workspaceDir(), 'Agents')
  const agentFile = join(userData, 'agent.json')
  await expect.poll(() => { try { return JSON.parse(readFileSync(agentFile, 'utf8')).port } catch { return 0 } }).toBeGreaterThan(0)

  // Exactly what Claude Code / Codex run (here with node instead of RoadWorks.exe).
  const transport = new StdioClientTransport({ command: process.execPath, args: [SHIM], env: { ...process.env, ROADWORKS_AGENT_FILE: agentFile, ROADWORKS_LAUNCH: '[]' } as Record<string, string>, stderr: 'pipe' })
  const client = new Client({ name: 'claude-code', version: '1.0.0' })
  await client.connect(transport)

  const tools = await client.listTools()
  expect(tools.tools.map((t) => t.name)).toEqual(expect.arrayContaining(['get_context', 'add_nodes', 'draw', 'add_graphic', 'render', 'arrange', 'comment']))

  const text = (r: any) => JSON.parse(r.content.find((c: any) => c.type === 'text').text)
  const ctx = text(await client.callTool({ name: 'get_context', arguments: {} }))
  expect(ctx.workspace).toBe('Agents')
  expect(ctx.node_types.map((t: any) => t.type)).toEqual(expect.arrayContaining(['note', 'sticky', 'graphic', 'videolink', 'icon']))

  // A small plan: a frame with notes, connected, a drawn star and a graphic.
  const added = text(await client.callTool({ name: 'add_nodes', arguments: { nodes: [
    { type: 'frame', text: 'Phase 1', ref: 'f', x: 0, y: 0, w: 700, h: 360 },
    { type: 'note', text: '# Recon\n- **Eyes on** OBJ\n- report', parent_ref: 'f', x: 30, y: 70, ref: 'a' },
    { type: 'sticky', text: 'Assault', parent_ref: 'f', x: 400, y: 70, ref: 'b' }
  ] } }))
  const ids = Object.fromEntries(added.created.map((c: any) => [c.ref, c.id]))
  await client.callTool({ name: 'connect', arguments: { edges: [{ from: ids.a, to: ids.b, label: 'then' }] } })
  await client.callTool({ name: 'draw', arguments: { shapes: [{ kind: 'star', x: 760, y: 40, w: 120, h: 120, color: '#f2c14e', fill: '#f2c14e59' }] } })
  const g = text(await client.callTool({ name: 'add_graphic', arguments: { svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 60"><rect width="200" height="60" rx="8" fill="#1f8639"/><text x="100" y="38" font-size="24" text-anchor="middle" fill="white">ROADWORKS</text><script>x()</script></svg>', x: 760, y: 220, title: 'Banner' } }))
  expect(g.node_id).toBeTruthy()
  const bad = await client.callTool({ name: 'update_nodes', arguments: { updates: [{ id: 'nope', x: 1 }] } })
  expect(bad.isError).toBe(true)

  let b = await boardJson(page)
  expect(b.nodes.map((n: any) => n.type).sort()).toEqual(['frame', 'graphic', 'note', 'sticky'])
  expect(b.nodes.find((n: any) => n.type === 'note').data.doc.content[0].type).toBe('heading')
  expect(b.edges[0].label).toBe('then')
  expect(b.strokes[0].kind).toBe('star')
  expect(b.nodes.find((n: any) => n.type === 'graphic').data.svg).not.toContain('script')
  expect(b.nodes.find((n: any) => n.type === 'graphic').data.svg).toContain('viewBox="0 0 200 60"')
  await expect(page.locator(`.react-flow__node[data-id="${g.node_id}"] svg text`)).toHaveText('ROADWORKS')
  await expect(page.locator('.pb-notice')).toContainText('Claude Code', { timeout: 5000 })

  // Render: a PNG of the board, made without moving the user's view.
  const before = (await boardJson(page)).viewport
  const shot: any = await client.callTool({ name: 'render', arguments: { max_size: 800 } })
  const img = shot.content.find((c: any) => c.type === 'image')
  expect(img.mimeType).toBe('image/png')
  const png = Buffer.from(img.data, 'base64')
  expect(png.subarray(1, 4).toString()).toBe('PNG')
  expect(png.readUInt32BE(16)).toBe(800)
  require('fs').writeFileSync(join(__dirname, '../../test-results/agent-render.png'), png)
  expect((await boardJson(page)).viewport).toEqual(before)

  const steps = await page.evaluate(() => { const w = (window as any).__planboard; return w.history.debug(w.workspace.getState().currentBoardId) })
  expect(steps).toHaveLength(1)
  // All of it is one undo step. (Click the empty corner between the minimap and the zoom bar.)
  const pane = (await page.locator('.react-flow__pane').boundingBox())!
  await page.locator('.react-flow__pane').click({ position: { x: pane.width - 4, y: pane.height - 52 } })
  await page.keyboard.press('Control+z')
  b = await boardJson(page)
  expect(b.nodes).toHaveLength(0)
  expect(b.strokes).toHaveLength(0)

  // The write switch.
  await page.evaluate(() => (window as any).__planboard.settings.getState().set({ agentsCanEdit: false }))
  const refused: any = await client.callTool({ name: 'add_nodes', arguments: { nodes: [{ type: 'sticky', text: 'x' }] } })
  expect(refused.isError).toBe(true)
  expect(refused.content[0].text).toMatch(/turned off/)
  await client.close()

  // The running app saved its tool list beside agent.json.
  const saved = JSON.parse(readFileSync(join(userData, 'agent-tools.json'), 'utf8'))
  expect(saved.tools.map((t: any) => t.name)).toEqual(tools.tools.map((t) => t.name))
  // The list shipped in the build (Works Connector answers from it before RoadWorks' first run) is the same file.
  // Its version is package.json's; an unpackaged test run reports Electron's version instead.
  const shipped = JSON.parse(readFileSync(join(__dirname, '../../resources/mcp/agent-tools.default.json'), 'utf8'))
  expect(shipped.version).toBe(JSON.parse(readFileSync(join(__dirname, '../../package.json'), 'utf8')).version)
  expect({ ...shipped, version: saved.version }).toEqual(saved)
  await app.close()

  // Closed: a new session's handshake is answered from that list without starting RoadWorks.
  // Only a tool call tries to start it, and here it can't (no agent.json, no launch command).
  const off = join(tmpDir('pb-e2e-off-'), 'agent.json')
  writeFileSync(join(off, '..', 'agent-tools.json'), JSON.stringify(saved))
  const offline = new Client({ name: 'claude-code', version: '1.0.0' })
  await offline.connect(new StdioClientTransport({ command: process.execPath, args: [SHIM], env: { ...process.env, ROADWORKS_AGENT_FILE: off, ROADWORKS_LAUNCH: '[]' } as Record<string, string>, stderr: 'pipe' }))
  expect(offline.getServerVersion()).toEqual({ name: 'roadworks', version: saved.version })
  expect(offline.getInstructions()).toBe(saved.instructions)
  expect((await offline.listTools()).tools.map((t) => t.name)).toEqual(saved.tools.map((t: any) => t.name))
  await expect(offline.callTool({ name: 'get_context', arguments: {} })).rejects.toThrow(/does not know how to start it/)
  await offline.close()
})

test('tools refuse what they cannot do instead of doing less', async () => {
  test.setTimeout(120_000)
  const { app, page, userData } = await launch()
  await createWorkspace(page, workspaceDir(), 'Honest')
  const agentFile = join(userData, 'agent.json')
  await expect.poll(() => { try { return JSON.parse(readFileSync(agentFile, 'utf8')).port } catch { return 0 } }).toBeGreaterThan(0)
  const transport = new StdioClientTransport({ command: process.execPath, args: [SHIM], env: { ...process.env, ROADWORKS_AGENT_FILE: agentFile, ROADWORKS_LAUNCH: '[]' } as Record<string, string>, stderr: 'pipe' })
  const client = new Client({ name: 'claude-code', version: '1.0.0' })
  await client.connect(transport)
  const text = (r: any) => r.content.find((c: any) => c.type === 'text').text
  const call = (name: string, args: Record<string, unknown>): Promise<any> => client.callTool({ name, arguments: args })
  const boardCount = (): Promise<number> => page.evaluate(() => Object.keys((window as any).__planboard.workspace.getState().boards).length)

  // An argument the tool does not take: refused, nothing added.
  const misspelt = await call('add_nodes', { nodes: [{ type: 'sticky', text: 'x' }], boardid: 'b1' })
  expect(misspelt.isError).toBe(true)
  expect(text(misspelt)).toMatch(/Unknown argument "boardid"/)
  expect((await boardJson(page)).nodes).toHaveLength(0)

  // A parent board that is not there: refused, no board made under another one.
  const boards = await boardCount()
  const lost = await call('create_board', { title: 'Lost', parent_id: 'no-such-board' })
  expect(lost.isError).toBe(true)
  expect(text(lost)).toMatch(/No board with id "no-such-board"/)
  expect(await boardCount()).toBe(boards)

  // A card whose text is too long: refused, not cut; a status that does not exist: refused, nothing made.
  const folder = JSON.parse(text(await call('add_folder', { name: 'Alex' }))).folder.id
  const project = JSON.parse(text(await call('add_project', { name: 'Grid', label: 'GRID', folder }))).project.id
  const phase = JSON.parse(text(await call('add_phase', { project, name: 'Now' }))).phase.id
  const long = await call('add_card', { phase, title: 'Crash', details: 'd'.repeat(501) })
  expect(long.isError).toBe(true)
  expect(text(long)).toMatch(/details is 501 characters; the most is 500/)
  const odd = await call('add_card', { phase, title: 'Crash', status: 'finished' })
  expect(odd.isError).toBe(true)
  expect(text(odd)).toMatch(/Status must be one of/)
  expect(JSON.parse(text(await call('find_cards', { query: '' }))).count).toBe(0)
  const ok = await call('add_card', { phase, title: 'Crash', details: 'd'.repeat(500), proof: 'p'.repeat(60) })
  expect(ok.isError).toBeFalsy()
  expect(JSON.parse(text(ok)).card.details).toHaveLength(500)

  // A limit over the most for search and search_library: refused with the most named, not answered with fewer.
  const wide = await call('search', { query: 'Crash', limit: 101 })
  expect(wide.isError).toBe(true)
  expect(text(wide)).toMatch(/limit is 101; the most is 100/)
  const wideIcons = await call('search_library', { query: 'star', limit: 61 })
  expect(wideIcons.isError).toBe(true)
  expect(text(wideIcons)).toMatch(/limit is 61; the most is 60/)
  expect((await call('search', { query: 'Crash', limit: 100 })).isError).toBeFalsy()

  // A node size under the smallest: refused with the smallest named, the node keeps its size.
  const sticky = JSON.parse(text(await call('add_nodes', { nodes: [{ type: 'sticky', text: 'size me', w: 200, h: 120 }] }))).created[0].id
  const tiny = await call('update_nodes', { updates: [{ id: sticky, x: 50, w: 3 }] })
  expect(tiny.isError).toBe(true)
  expect(text(tiny)).toMatch(/w is 3; the smallest is 5/)
  const kept = (await boardJson(page)).nodes.find((n: any) => n.id === sticky)
  expect([kept.x, kept.w, kept.h]).not.toEqual([50, 3, 120])
  expect(kept.w).toBe(200)

  // The tool list an agent reads states the limits.
  const tools: any = await client.listTools()
  const desc = (tool: string, field: string): string => tools.tools.find((t: any) => t.name === tool).inputSchema.properties[field].description
  expect(desc('add_card', 'details')).toMatch(/most 500 characters/)
  expect(desc('add_card', 'proof')).toMatch(/most 60 characters/)
  expect(desc('search', 'limit')).toMatch(/most 100/)

  await client.close()
  await app.close()
})
