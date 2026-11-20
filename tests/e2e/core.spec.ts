import { test, expect } from '@playwright/test'
import { readFileSync, readdirSync } from 'fs'
import { join } from 'path'
import { launch, createWorkspace, workspaceDir, boardJson, closeLikeUser } from './helpers'

test('create a workspace, add nodes, edit text, and it persists across restarts', async () => {
  const ws = workspaceDir()
  let { app, page, userData } = await launch()
  await createWorkspace(page, ws, 'Ops')

  // Add a note from the rail and type into it.
  await page.getByRole('button', { name: 'Note (N)' }).click()
  const editor = page.locator('.pb-note .ProseMirror')
  await expect(editor).toBeVisible()
  await editor.click()
  await page.keyboard.type('Phase line BRAVO at 0600')
  await page.keyboard.press('Escape')

  // A sticky and a checklist via keyboard shortcuts.
  await page.locator('.react-flow__pane').click({ position: { x: 700, y: 600 } })
  await page.keyboard.press('s')
  await page.keyboard.type('Bring smoke')
  await page.keyboard.press('Escape')
  await page.locator('.react-flow__pane').click({ position: { x: 300, y: 650 } })
  await page.keyboard.press('t')
  const add = page.locator('.pb-todo-add input').first()
  await add.click()
  await add.fill('Fix vehicle spawn !high #release tomorrow 5pm')
  await add.press('Enter')
  await expect(page.locator('.pb-todo-text').first()).toHaveValue('Fix vehicle spawn')
  await expect(page.locator('.pb-chip.prio-3').first()).toBeVisible()

  const b = await boardJson(page)
  expect(b.nodes.map((n: any) => n.type).sort()).toEqual(['note', 'sticky', 'todo'])
  const noteInMemory = JSON.stringify(b.nodes.find((n: any) => n.type === 'note').data)
  if (!noteInMemory.includes('BRAVO')) console.log('NOTE-IN-MEMORY', noteInMemory)
  await page.screenshot({ path: 'test-results/shots/board.png' })

  await closeLikeUser(app)

  // Board file on disk is named by id and contains the text.
  const files = readdirSync(join(ws, 'boards'))
  expect(files.length).toBeGreaterThanOrEqual(1)
  const all = files.map((f) => readFileSync(join(ws, 'boards', f), 'utf8')).join('\n')
  if (!all.includes('Phase line BRAVO at 0600')) console.log('DISK', all.slice(0, 1500))
  expect(all).toContain('Phase line BRAVO at 0600')

  ;({ app, page } = await launch(userData))
  await page.waitForSelector('.pb-canvas .react-flow')
  await expect(page.locator('.pb-note .ProseMirror')).toContainText('Phase line BRAVO at 0600')
  await expect(page.locator('.pb-sticky-text')).toHaveText('Bring smoke')
  await app.close()
})

test('an edit made right before quitting is saved', async () => {
  const ws = workspaceDir()
  let { app, page, userData } = await launch()
  await createWorkspace(page, ws, 'Quit test')
  await page.getByRole('button', { name: 'Title' }).click()
  await page.keyboard.type('Last second edit')
  await closeLikeUser(app)
  ;({ app, page } = await launch(userData))
  await page.waitForSelector('.pb-canvas .react-flow')
  await expect(page.locator('.pb-title h1')).toHaveText('Last second edit')
  await app.close()
})

test('undo and redo a node creation', async () => {
  const { app, page } = await launch()
  await createWorkspace(page, workspaceDir())
  await page.getByRole('button', { name: 'Sticky note (S)' }).click()
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  expect((await boardJson(page)).nodes).toHaveLength(1)
  await page.keyboard.press('Control+z')
  expect((await boardJson(page)).nodes).toHaveLength(0)
  await page.keyboard.press('Control+y')
  expect((await boardJson(page)).nodes).toHaveLength(1)
  await app.close()
})

test('command palette finds a note on another board', async () => {
  const { app, page } = await launch()
  await createWorkspace(page, workspaceDir())
  await page.evaluate(() => {
    const s = (window as any).__planboard.workspace.getState()
    const child = s.createBoard(s.currentBoardId, 'Logistics')
    s.change(child.id, (b: any) => {
      b.nodes.push({ id: 'abcdefabcdef', type: 'sticky', x: 0, y: 0, w: 200, h: 200, z: 1, data: { text: 'Resupply at grid 047 082', colorIdx: 2 }, dataVersion: 1 })
    })
  })
  await page.keyboard.press('Control+k')
  await page.keyboard.type('resupply')
  await expect(page.locator('.pb-palette-row').filter({ hasText: 'Resupply at grid' })).toBeVisible()
  await page.keyboard.press('Enter')
  await expect(page.locator('.pb-crumb.current')).toHaveText('Logistics')
  await app.close()
})
