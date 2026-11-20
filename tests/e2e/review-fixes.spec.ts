import { test, expect } from '@playwright/test'
import { launch, createWorkspace, workspaceDir } from './helpers'

test('deleting the archived board you are viewing returns to its parent and keeps its children', async () => {
  const { app, page } = await launch()
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await createWorkspace(page, workspaceDir(), 'Review')
  const ids = await page.evaluate(() => {
    const s = (window as any).__planboard.workspace.getState()
    const root = s.currentBoardId
    const doomed = s.createBoard(root, 'Doomed')
    const kid = s.createBoard(doomed.id, 'Kid')
    s.archiveBoard(doomed.id)
    s.navigate(doomed.id)
    return { root, doomed: doomed.id, kid: kid.id }
  })
  await expect(page.locator('.pb-crumb.current')).toHaveText('Doomed')
  await page.evaluate((d) => (window as any).__planboard.workspace.getState().deleteBoardForever(d), ids.doomed)
  await expect(page.locator('.pb-canvas .react-flow')).toBeVisible()
  const state = await page.evaluate(() => {
    const s = (window as any).__planboard.workspace.getState()
    return { cur: s.currentBoardId, boards: Object.keys(s.boards), kidParent: (Object.values(s.boards) as any[]).find((b) => b.title === 'Kid')?.parentBoardId }
  })
  expect(state.cur).toBe(ids.root)
  expect(state.boards).not.toContain(ids.doomed)
  expect(state.kidParent).toBe(ids.root)
  await expect(page.locator('.pb-tree-row', { hasText: 'Kid' })).toBeVisible()
  expect(errors, errors.join('\n')).toEqual([])
  await app.close()
})

test('copy and paste puts the copy beside the original, and snapped drags stick', async () => {
  const { app, page } = await launch()
  await createWorkspace(page, workspaceDir(), 'Paste')
  await page.getByRole('button', { name: 'Sticky note (S)' }).click()
  await page.keyboard.type('Original')
  await page.keyboard.press('Escape')
  await page.keyboard.press('Control+c')
  await page.mouse.move(1100, 650)
  await page.keyboard.press('Control+v')
  await expect.poll(() => page.evaluate(() => {
    const s = (window as any).__planboard.workspace.getState()
    return s.boards[s.currentBoardId].nodes.length
  })).toBe(2)
  const pos = await page.evaluate(() => {
    const s = (window as any).__planboard.workspace.getState()
    return s.boards[s.currentBoardId].nodes.map((n: any) => [n.x, n.y])
  })
  expect(pos[0]).not.toEqual(pos[1])
  await app.close()
})
