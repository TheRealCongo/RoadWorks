import { test, expect, Page } from '@playwright/test'
import { launch, createWorkspace, workspaceDir, boardJson } from './helpers'

/** Adds nodes straight through the store (positions matter here, not the add UI). */
async function addNodes(page: Page, nodes: { id: string; type: string; x: number; y: number; w?: number; h?: number; data?: unknown; parentId?: string }[]) {
  await page.evaluate((list) => {
    const s = (window as any).__planboard.workspace.getState()
    s.change(s.currentBoardId, (b: any) => {
      for (const n of list) b.nodes.push({ w: 200, h: 120, z: 1, dataVersion: 1, data: n.data ?? { text: n.id, colorIdx: 1 }, ...n })
    })
  }, nodes)
}

const pos = (b: any, id: string) => b.nodes.find((n: any) => n.id === id)
const run = (page: Page, id: string) => page.evaluate((c) => (window as any).__planboard.runCommand(c), id)
const select = (page: Page, ids: string[]) => page.evaluate((x) => (window as any).__planboard.workspace.getState().setSelection(x), ids)

test('grid, flow, sort into frames, smart frames and align', async () => {
  const { app, page } = await launch()
  await createWorkspace(page, workspaceDir(), 'Arrange')

  // 1. Six scattered stickies -> grid, then one undo restores them.
  const scattered = [[50, 40], [700, 500], [300, 900], [1200, 80], [60, 600], [900, 300]]
  await addNodes(page, scattered.map(([x, y], i) => ({ id: 's' + i, type: 'sticky', x, y, w: 200, h: 200 })))
  const before = await boardJson(page)
  await select(page, scattered.map((_, i) => 's' + i))
  await run(page, 'arrange.grid')
  let b = await boardJson(page)
  const xs = [...new Set(scattered.map((_, i) => pos(b, 's' + i).x))].sort((p, q) => p - q)
  const ys = [...new Set(scattered.map((_, i) => pos(b, 's' + i).y))].sort((p, q) => p - q)
  // 6 items -> ceil(sqrt(9.6)) = 4 columns, 2 rows, 224 px pitch (200 + 24 gap).
  expect(xs.length).toBe(4)
  expect(ys.length).toBe(2)
  for (let i = 1; i < xs.length; i++) expect(xs[i] - xs[i - 1]).toBe(224)
  await page.evaluate(() => (window as any).__planboard.workspace.getState().undo())
  b = await boardJson(page)
  for (let i = 0; i < 6; i++) expect([pos(b, 's' + i).x, pos(b, 's' + i).y]).toEqual([pos(before, 's' + i).x, pos(before, 's' + i).y])

  // 2. A chain of three notes -> flow left to right.
  await addNodes(page, [
    { id: 'c1', type: 'note', x: 900, y: 1500, data: { doc: { type: 'doc', content: [{ type: 'paragraph' }] } } },
    { id: 'c2', type: 'note', x: 100, y: 1300, data: { doc: { type: 'doc', content: [{ type: 'paragraph' }] } } },
    { id: 'c3', type: 'note', x: 500, y: 1800, data: { doc: { type: 'doc', content: [{ type: 'paragraph' }] } } }
  ])
  await page.evaluate(() => {
    const s = (window as any).__planboard.workspace.getState()
    s.change(s.currentBoardId, (b: any) => {
      const style = { line: 'solid', arrow: 'end', curve: 'bezier', width: 2 }
      b.edges.push({ id: 'e1', from: 'c1', to: 'c2', style }, { id: 'e2', from: 'c2', to: 'c3', style })
    })
  })
  await select(page, ['c1', 'c2', 'c3'])
  await run(page, 'arrange.flowLR')
  b = await boardJson(page)
  expect(pos(b, 'c1').x).toBeLessThan(pos(b, 'c2').x)
  expect(pos(b, 'c2').x).toBeLessThan(pos(b, 'c3').x)
  expect(Math.abs(pos(b, 'c1').y - pos(b, 'c3').y)).toBeLessThan(5)

  // 3. Four todos, two fully done -> sort into frames by status.
  const todo = (done: boolean) => ({ title: '', hideDone: false, items: [{ id: 'i' + Math.random(), text: 'x', done, priority: 0, tags: [] }] })
  await addNodes(page, [
    { id: 't1', type: 'todo', x: 0, y: 2400, data: todo(true) },
    { id: 't2', type: 'todo', x: 400, y: 2400, data: todo(false) },
    { id: 't3', type: 'todo', x: 800, y: 2400, data: todo(true) },
    { id: 't4', type: 'todo', x: 1200, y: 2400, data: todo(false) }
  ])
  await select(page, ['t1', 't2', 't3', 't4'])
  await run(page, 'arrange.frames.status')
  b = await boardJson(page)
  const frames = b.nodes.filter((n: any) => n.type === 'frame')
  expect(frames).toHaveLength(2)
  for (const f of frames) expect(b.nodes.filter((n: any) => n.parentId === f.id)).toHaveLength(2)
  const doneFrame = frames.find((f: any) => b.nodes.filter((n: any) => n.parentId === f.id).every((n: any) => ['t1', 't3'].includes(n.id)))
  expect(doneFrame).toBeTruthy()

  // 4. A smart frame re-arranges its children after one is added.
  await addNodes(page, [{ id: 'sf', type: 'frame', x: 0, y: 3200, w: 900, h: 500, data: { title: 'Bin', arrange: { mode: 'grid' } } }])
  await addNodes(page, [
    { id: 'k1', type: 'sticky', x: 300, y: 260, parentId: 'sf' },
    { id: 'k2', type: 'sticky', x: 37, y: 199, parentId: 'sf' }
  ])
  await expect.poll(async () => {
    const bb = await boardJson(page)
    const k1 = pos(bb, 'k1'), k2 = pos(bb, 'k2')
    return k1.y === k2.y && Math.abs(k1.x - k2.x) === 224 && Math.min(k1.x, k2.x) === 24 && k1.y === 56
  }, { timeout: 3000 }).toBe(true)

  // 5. Align left.
  await addNodes(page, [
    { id: 'a1', type: 'sticky', x: 100, y: 4000 }, { id: 'a2', type: 'sticky', x: 260, y: 4300 }, { id: 'a3', type: 'sticky', x: 410, y: 4600 }
  ])
  await select(page, ['a1', 'a2', 'a3'])
  await run(page, 'arrange.align.left')
  b = await boardJson(page)
  expect(new Set(['a1', 'a2', 'a3'].map((id) => pos(b, id).x))).toEqual(new Set([100]))

  // The Ctrl+Shift+L popover opens on the canvas.
  await page.locator('.react-flow__pane').click({ position: { x: 600, y: 300 } })
  await page.keyboard.press('Control+Shift+L')
  await expect(page.locator('.pb-menu')).toContainText('Sort into frames by')
  await page.keyboard.press('Escape')
  await app.close()
})
