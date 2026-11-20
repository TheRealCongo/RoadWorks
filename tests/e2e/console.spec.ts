import { test, expect } from '@playwright/test'
import { writeFileSync } from 'fs'
import { join } from 'path'
import { launch, createWorkspace, workspaceDir, closeLikeUser } from './helpers'

/** Each page tab in the top bar, the panes it shows (left to right) and the pane that is its main one. */
const PAGES: { tab: string; panes: string[]; main: string }[] = [
  { tab: 'overview', panes: ['Overview'], main: 'overview' },
  { tab: 'boards', panes: ['Boards', 'Canvas', 'Library', 'Comments', 'Agent', 'History', 'Browser'], main: 'canvas' },
  { tab: 'roadmap', panes: ['Roadmap'], main: 'roadmap' },
  { tab: 'tasks', panes: ['Lists', 'Tasks', 'Task'], main: 'tasks' },
  { tab: 'templates', panes: ['Sources', 'Templates'], main: 'templates' },
  { tab: 'distribution', panes: ['Kits', 'Release kit'], main: 'kit' }
]

test('console shell: every page tab, pane tabs show and hide panes, the page and panes are remembered', async () => {
  const ws = workspaceDir()
  let { app, page, userData } = await launch()
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await createWorkspace(page, ws, 'Console')

  // The frame: spine name, readouts, six page tabs with Boards lit.
  await expect(page.locator('.spine .brand-name')).toHaveText('RoadWorks')
  await expect(page.locator('.readout[data-readout="workspace"] .val')).toHaveText('Console')
  await expect(page.locator('.pagetabs [data-page-tab]')).toHaveCount(6)
  await expect(page.locator('[data-page-tab="boards"]')).toHaveAttribute('aria-current', 'page')

  for (const p of PAGES) {
    await page.locator(`[data-page-tab="${p.tab}"]`).click()
    await expect(page.locator(`[data-page-tab="${p.tab}"]`)).toHaveAttribute('aria-current', 'page')
    await expect(page.locator('.pagetabs [aria-current="page"]')).toHaveCount(1)
    await expect(page.locator('.toolbar .panels .tab')).toHaveText(p.panes)
    await expect(page.locator(`#page-root [data-pane="${p.main}"]`)).toBeVisible()
  }
  // Overview and Roadmap are the roadmap's Overview tab and its projects.
  await page.locator('[data-page-tab="overview"]').click()
  await expect(page.locator('.rm-tab.ov.lit')).toBeVisible()
  await page.locator('[data-page-tab="roadmap"]').click()
  await expect(page.locator('.rm-tab.ov.lit')).toHaveCount(0)

  // Tasks: Lists hides and comes back from the toolbar.
  await page.locator('[data-page-tab="tasks"]').click()
  const lists = page.locator('.toolbar [data-pane-tab="lists"]')
  await expect(lists).toHaveAttribute('aria-pressed', 'true')
  await lists.click()
  await expect(lists).toHaveAttribute('aria-pressed', 'false')
  await expect(page.locator('[data-pane="lists"]')).toHaveCount(0)
  await expect(page.locator('[data-pane="tasks"]')).toBeVisible()
  await lists.click()
  await expect(page.locator('[data-pane="lists"]')).toBeVisible()

  // Boards: the docked panels are panes too, and the last pane showing stays.
  await page.locator('[data-page-tab="boards"]').click()
  await page.locator('.toolbar [data-pane-tab="library"]').click()
  await expect(page.locator('.pb-sidepanel[data-panel="library"]')).toBeVisible()
  await page.locator('.toolbar [data-pane-tab="threads"]').click()
  await expect(page.locator('.pb-sidepanel[data-panel="threads"]')).toBeVisible()
  await expect(page.locator('.pb-sidepanel')).toHaveCount(1)
  await page.locator('.toolbar [data-pane-tab="threads"]').click()
  await expect(page.locator('.pb-sidepanel')).toHaveCount(0)
  // Version history (its command, its pane-head button) opens as a pane and lists the snapshot it just took.
  await page.evaluate(() => (window as any).__planboard.runCommand('board.history'))
  await expect(page.locator('.pb-sidepanel[data-panel="history"] .pb-history-list button').first()).toBeVisible()
  await page.locator('.pb-canvas-head button[aria-label="History"]').click()
  await expect(page.locator('.pb-sidepanel')).toHaveCount(0)
  await page.locator('.toolbar [data-pane-tab="tree"]').click()
  await expect(page.locator('[data-pane="tree"]')).toHaveCount(0)
  await page.locator('.toolbar [data-pane-tab="canvas"]').click()
  await expect(page.locator('.pb-canvas .react-flow')).toBeVisible()
  await expect(page.locator('.toolbar [data-pane-tab="canvas"]')).toHaveAttribute('aria-pressed', 'true')
  await page.locator('.toolbar [data-pane-tab="tree"]').click()
  await expect(page.locator('.pb-tree-row').first()).toBeVisible()

  // The canvas head keeps the old top bar's tools: search everything, back to the board you came from.
  await page.locator('.findbtn').click()
  await expect(page.locator('.pb-palette')).toBeVisible()
  await page.keyboard.press('Escape')
  const kid = await page.evaluate(() => {
    const s = (window as any).__planboard.workspace.getState()
    const b = s.createBoard(s.currentBoardId, 'Supply')
    s.navigate(b.id)
    return b.id
  })
  await expect(page.locator('.pb-crumb.current')).toHaveText('Supply')
  await page.locator('.pb-canvas-head button[aria-label="Back"]').click()
  await expect(page.locator('.pb-crumb.current')).not.toHaveText('Supply')
  expect(kid).toBeTruthy()

  // Next start: the same page, with Lists hidden again.
  await page.locator('[data-page-tab="tasks"]').click()
  await lists.click()
  await expect(lists).toHaveAttribute('aria-pressed', 'false')
  await expect.poll(() => page.evaluate(() => (window as any).pb.app.getSettings().then((s: any) => [s.page, s.hiddenPanes.tasks]))).toEqual(['tasks', ['lists']])
  await closeLikeUser(app)
  ;({ app, page } = await launch(userData))
  await expect(page.locator('[data-page-tab="tasks"]')).toHaveAttribute('aria-current', 'page', { timeout: 20_000 })
  await expect(page.locator('.toolbar [data-pane-tab="lists"]')).toHaveAttribute('aria-pressed', 'false')
  await expect(page.locator('[data-pane="tasks"]')).toBeVisible()
  expect(errors, errors.join('\n')).toEqual([])
  await app.close()
})

test('a page that fails to draw keeps the bars: it says what went wrong and another page tab clears it', async () => {
  const ws = workspaceDir()
  // A card whose title isn't text gets past parseRoadmap but can't be drawn, so the Overview fails.
  writeFileSync(
    join(ws, 'roadmap.json'),
    JSON.stringify({
      schema: 1,
      title: 'Broken',
      groups: { alex: { name: 'Alex', order: 10 } },
      projects: { cdl: { name: 'Lights', label: 'CDL', group: 'alex', order: 10 } },
      phases: { p1: { project: 'cdl', name: 'Now', future: false, order: 10 } },
      items: { c1: { project: 'cdl', phase: 'p1', s: 'open', t: { bad: true }, order: 10 } },
      updatedAt: ''
    })
  )
  const { app, page } = await launch()
  await createWorkspace(page, ws, 'Broken')
  await page.locator('[data-page-tab="overview"]').click()
  await expect(page.locator('[data-pane="error"]')).toContainText('This page hit a display error')
  await expect(page.locator('.pagetabs [data-page-tab]')).toHaveCount(6)
  await page.locator('[data-page-tab="boards"]').click()
  await expect(page.locator('[data-pane="error"]')).toHaveCount(0)
  await expect(page.locator('.pb-canvas .react-flow')).toBeVisible()
  await app.close()
})
