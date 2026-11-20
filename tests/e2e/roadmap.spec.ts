import { test, expect, type Page } from '@playwright/test'
import { existsSync, readFileSync, writeFileSync } from 'fs'
import { join } from 'path'
import { unzipSync, strFromU8 } from 'fflate'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { launch, createWorkspace, workspaceDir, tmpDir, closeLikeUser } from './helpers'

const SHIM = join(__dirname, '../../resources/mcp/roadworks-mcp.cjs')
const text = (r: any): any => {
  const t = r.content.find((c: any) => c.type === 'text').text
  try {
    return JSON.parse(t)
  } catch {
    return t
  }
}
/** The plan-board folder of a project as RoadWorks currently sees it (after main re-reads a hand-edited roadmap.json). */
const folderOf = (page: Page, project: string): Promise<string | null> =>
  page.evaluate(async (p) => (await (window as any).pb.roadmap.get())?.doc.projects[p]?.folder ?? null, project)

test('roadmap: view, agent tools, editing, plan boards and their folder copies', async () => {
  test.setTimeout(180_000)
  const ws = workspaceDir()
  const { app, page, userData } = await launch()
  await createWorkspace(page, ws, 'Roadmap')

  await page.locator('[data-page-tab="roadmap"]').click()
  // A new workspace starts with a neutral roadmap: called Roadmap, no folders, the RoadWorks icon as its logo.
  await expect(page.locator('.rm-view h1')).toHaveText('No folders yet')
  await expect(page.locator('.rm-brand-name')).toHaveText('Roadmap')
  await expect(page.locator('.rm-logo')).toHaveAttribute('src', /roadworks-logo/)
  await expect(page.locator('.rm-folders .rm-folder')).toHaveCount(0)

  // An agent builds the roadmap through the same MCP server as the board tools.
  const agentFile = join(userData, 'agent.json')
  await expect.poll(() => { try { return JSON.parse(readFileSync(agentFile, 'utf8')).port } catch { return 0 } }).toBeGreaterThan(0)
  const transport = new StdioClientTransport({ command: process.execPath, args: [SHIM], env: { ...process.env, ROADWORKS_AGENT_FILE: agentFile, ROADWORKS_LAUNCH: '[]' } as Record<string, string>, stderr: 'pipe' })
  const client = new Client({ name: 'claude-code', version: '1.0.0' })
  await client.connect(transport)
  const names = (await client.listTools()).tools.map((t) => t.name)
  expect(names).toEqual(expect.arrayContaining(['get_context', 'add_nodes', 'get_roadmap', 'add_folder', 'add_card', 'update_card', 'find_cards']))
  expect(text(await client.callTool({ name: 'get_roadmap', arguments: {} })).folders).toEqual([])
  expect(text(await client.callTool({ name: 'add_folder', arguments: { name: 'Tools' } })).folder.id).toBe('tools')
  expect(text(await client.callTool({ name: 'add_project', arguments: { name: 'Tactical Graphics', label: 'CTG' } })).project.folder).toBe('tools')
  const phase = text(await client.callTool({ name: 'add_phase', arguments: { project: 'ctg', name: 'Test', when: 'Next' } })).phase.id
  const card = text(await client.callTool({ name: 'add_card', arguments: { phase, title: 'Physical controller', status: 'test', proof: 'Pad pending' } })).card.id
  const refused = await client.callTool({ name: 'add_card', arguments: { phase: 'nope', title: 'x' } })
  expect(refused.isError).toBe(true)
  await client.close()

  // The view follows the file live, opens at the project and shows the card.
  await expect(page.locator('.rm-view h1')).toHaveText('Tactical Graphics')
  await expect(page.locator('.rm-tab.lit')).toContainText('Tools')
  await expect(page.locator('.rm-card h3')).toHaveText('Physical controller')

  // Edit the card in the UI: status Done.
  await page.locator('.rm-card', { hasText: 'Physical controller' }).click()
  await page.locator('.rm-status-opt', { hasText: 'Done' }).click()
  await page.locator('.pb-modal button.primary', { hasText: 'Save' }).click()
  const file = join(ws, 'roadmap.json')
  await expect.poll(() => JSON.parse(readFileSync(file, 'utf8')).items[card].s).toBe('done')

  // + folder from the top bar, then + New project inside it.
  await page.locator('.rm-tab.add').click()
  await page.getByRole('textbox', { name: 'Folder name' }).fill('Quartermaster')
  await page.locator('.pb-modal button.primary').click()
  await page.locator('#rm-folder-quartermaster').click()
  await page.locator('.rm-menu button', { hasText: '+ New project' }).click()
  await page.locator('.pb-modal input').first().fill('Whiteboard')
  await page.locator('.pb-modal button.primary').click()
  await expect(page.locator('.rm-view h1')).toHaveText('Whiteboard')
  await expect.poll(() => JSON.parse(readFileSync(file, 'utf8')).projects.w?.group).toBe('quartermaster')

  // Plan boards: under the project's board in RoadWorks, and copied to a folder chosen for the project.
  await page.locator('#rm-folder-tools').click()
  await page.locator('.rm-menu button', { hasText: 'CTG' }).click()
  await page.locator('.rm-boards button', { hasText: 'Plan board' }).click()
  await page.locator('.pb-modal input').fill('Controller test plan')
  await page.locator('.pb-modal button', { hasText: 'Create' }).click()
  await page.waitForSelector('.pb-canvas .react-flow')
  const boards = await page.evaluate(() => {
    const s = (window as any).__planboard.workspace.getState()
    return Object.values(s.boards).map((b: any) => ({ id: b.id, title: b.title, parent: b.parentBoardId }))
  })
  const projectBoard = boards.find((b: any) => b.title === 'Tactical Graphics')!
  const planBoard = boards.find((b: any) => b.title === 'Controller test plan')!
  expect(planBoard.parent).toBe(projectBoard.id)
  await expect.poll(() => JSON.parse(readFileSync(file, 'utf8')).projects.ctg.boardId).toBe(projectBoard.id)

  // The folder is normally chosen in a dialog (which also trusts it); here: trust it, then set it in the file.
  const copies = tmpDir('pb-e2e-copies-')
  await page.evaluate((d) => (window as any).pb.app.setSettings({ roadmapFolders: [d] }), copies)
  const doc = JSON.parse(readFileSync(file, 'utf8'))
  doc.projects.ctg.folder = copies
  writeFileSync(file, JSON.stringify(doc, null, 1))
  await expect.poll(() => folderOf(page, 'ctg')).toBe(copies)
  await page.evaluate(() => (window as any).__planboard.addNode('sticky', 100, 100))
  const copy = join(copies, 'RoadWorks', 'Controller test plan.roadworks')
  await expect.poll(() => existsSync(copy), { timeout: 15000 }).toBe(true)
  const pkg = unzipSync(new Uint8Array(readFileSync(copy)))
  expect(JSON.parse(strFromU8(pkg['manifest.json'])).title).toBe('Controller test plan')
  expect(JSON.parse(readFileSync(join(copies, 'RoadWorks', '.roadworks-index.json'), 'utf8'))[planBoard.id]).toBe('Controller test plan.roadworks')

  // A folder RoadWorks was never told to trust is refused.
  const elsewhere = tmpDir('pb-e2e-untrusted-')
  const d2 = JSON.parse(readFileSync(file, 'utf8'))
  d2.projects.ctg.folder = elsewhere
  writeFileSync(file, JSON.stringify(d2, null, 1))
  await expect.poll(() => folderOf(page, 'ctg')).toBe(elsewhere)
  const res = await page.evaluate(async (pid) => {
    const s = (window as any).__planboard.workspace.getState()
    try {
      await (window as any).pb.roadmap.savePlanBoards(pid, Object.values(s.boards))
      return 'written'
    } catch (e) {
      return String((e as Error).message)
    }
  }, 'ctg')
  expect(res).toMatch(/not chosen in RoadWorks/)
  expect(existsSync(join(elsewhere, 'RoadWorks'))).toBe(false)

  await closeLikeUser(app)
})
