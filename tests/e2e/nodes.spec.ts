import { test, expect } from '@playwright/test'
import { launch, createWorkspace, workspaceDir } from './helpers'

/** Creates one node of every registered type, opens each focus editor, and checks nothing throws. */
test('every node type renders, opens and survives a reload', async () => {
  const { app, page, userData } = await launch()
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await createWorkspace(page, workspaceDir(), 'Nodes')
  const types: string[] = await page.evaluate(() => (window as any).__planboard.nodeTypes())
  expect(types.length).toBeGreaterThan(5)
  let i = 0
  for (const t of types) {
    if (t === 'board') continue
    await page.evaluate(([type, x, y]) => (window as any).__planboard.addNode(type, x, y), [t, (i % 5) * 700, Math.floor(i / 5) * 600] as const)
    await page.keyboard.press('Escape')
    i++
  }
  await page.waitForTimeout(800)
  const ids: { id: string; type: string }[] = await page.evaluate(() => {
    const s = (window as any).__planboard.workspace.getState()
    return s.boards[s.currentBoardId].nodes.map((n: any) => ({ id: n.id, type: n.type }))
  })
  expect(ids.length).toBe(types.filter((t) => t !== 'board').length)
  // Focus editors
  for (const n of ids) {
    const hasFocus = await page.evaluate((id) => {
      const s = (window as any).__planboard.workspace.getState()
      s.setFocus(id)
      return !!s.focusNodeId
    }, n.id)
    if (hasFocus) {
      await page.waitForTimeout(250)
      await page.evaluate(() => (window as any).__planboard.workspace.getState().setFocus(null))
    }
  }
  await page.evaluate(() => (window as any).__planboard.workspace.getState().flushSaves())
  expect(errors, errors.join('\n')).toEqual([])
  await page.screenshot({ path: 'test-results/shots/all-nodes.png' })
  await app.close()

  const again = await launch(userData)
  const errors2: string[] = []
  again.page.on('pageerror', (e) => errors2.push(e.message))
  await again.page.waitForSelector('.pb-canvas .react-flow')
  await again.page.waitForTimeout(800)
  const count = await again.page.evaluate(() => {
    const s = (window as any).__planboard.workspace.getState()
    return s.boards[s.currentBoardId].nodes.length
  })
  expect(count).toBe(ids.length)
  expect(errors2, errors2.join('\n')).toEqual([])
  await again.app.close()
})
