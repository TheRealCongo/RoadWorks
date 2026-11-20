import { test, expect } from '@playwright/test'
import { join } from 'path'
import { launch, createWorkspace, workspaceDir, boardJson } from '../helpers'

// Uses the real Claude Code CLI (and the user's Claude account): run with PB_LIVE=1.
test.skip(!process.env.PB_LIVE, 'live agent test: set PB_LIVE=1')

test('the Agent panel runs Claude Code, which draws on the board through RoadWorks tools', async () => {
  test.setTimeout(300_000)
  const { app, page } = await launch()
  await createWorkspace(page, workspaceDir(), 'Live agents')
  await page.locator('.react-flow__pane').click({ position: { x: 600, y: 400 } })
  await page.keyboard.press('Control+j')
  const panel = page.locator('.pb-sidepanel[data-panel="agent"]')
  await expect(panel).toBeVisible()
  await panel.getByLabel('Agent', { exact: true }).selectOption('claude')
  await panel.getByLabel('Prompt').fill(
    'Add a sticky note whose text is exactly "Hello from Claude", and draw a yellow filled star (kind star) about 120px wide to the right of it. Then render the board once to check. Keep it quick.'
  )
  await panel.getByRole('button', { name: /Run/ }).click()
  const run = panel.locator('.pb-run').first()
  await expect(run).toHaveClass(/ok|failed/, { timeout: 240_000 })
  const transcript = await run.innerText()
  console.log('TRANSCRIPT\n' + transcript)
  await expect(run).toHaveClass(/ok/)
  const b = await boardJson(page)
  expect(b.nodes.some((n: any) => n.type === 'sticky' && /Hello from Claude/.test(n.data.text))).toBe(true)
  expect(b.strokes.some((s: any) => s.kind === 'star')).toBe(true)
  await page.screenshot({ path: join(__dirname, '../../../test-results/live-claude.png') })
  // The whole run is one undo step.
  await run.getByRole('button', { name: 'Undo run' }).click()
  const after = await boardJson(page)
  expect(after.nodes).toHaveLength(0)
  expect(after.strokes).toHaveLength(0)
  await app.close()
})
