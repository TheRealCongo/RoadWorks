import { test, expect } from '@playwright/test'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs'
import { join } from 'path'
import { launch, tmpDir, closeLikeUser } from './helpers'

test('first launch shows the welcome screen', async () => {
  const { app, page } = await launch()
  await expect(page.locator('.pb-welcome h1')).toHaveText('RoadWorks')
  await expect(page).toHaveTitle(/RoadWorks/)
  await expect(page.getByRole('button', { name: 'Create a workspace' })).toBeVisible()
  // Not installed by BaseWorks: no DataFolder, workspaces go wherever the user picks.
  await expect(page.locator('.pb-welcome-where')).toHaveCount(0)
  await page.screenshot({ path: 'test-results/shots/welcome.png' })
  await app.close()
})

test('installed by BaseWorks: workspaces are made in its DataFolder from a name alone', async () => {
  test.setTimeout(120_000)
  // BaseWorks' settings file. RoadWorks also reads it from its user data folder, so the test puts it there.
  const data = join(tmpDir('pb-e2e-suite-'), 'Works', 'RoadWorks')
  mkdirSync(data, { recursive: true })
  const userData = tmpDir('pb-e2e-ud-')
  const settingsFile = join(userData, 'RoadWorks.settings.json')
  writeFileSync(settingsFile, JSON.stringify({ ManagedBy: 'BaseWorks', DataFolder: data }))
  const { app, page } = await launch(userData)
  await expect(page.locator('.pb-welcome-where')).toHaveText(`New workspaces go in ${data}`)

  // Folder dialogs are stubbed: they record where they would start, and are cancelled.
  await app.evaluate(({ dialog }) => {
    const g = globalThis as unknown as { starts: (string | undefined)[] }
    g.starts = []
    dialog.showOpenDialog = (async (...args: Electron.OpenDialogOptions[]) => {
      g.starts.push(args[args.length - 1].defaultPath)
      return { canceled: true, filePaths: [] }
    }) as typeof dialog.showOpenDialog
  })
  const starts = (): Promise<(string | undefined)[]> => app.evaluate(() => (globalThis as unknown as { starts: (string | undefined)[] }).starts)
  await page.getByRole('button', { name: 'Open a workspace' }).click()
  await expect.poll(starts).toEqual([data])

  // Create a workspace: no folder dialog, only the name; main makes the folder in the DataFolder.
  await page.getByRole('button', { name: 'Create a workspace' }).click()
  await expect(page.locator('.pb-modal')).toContainText(`It gets its own folder in ${data}`)
  await page.locator('.pb-modal input').fill('Ops: week 1')
  await page.getByRole('button', { name: 'Create workspace', exact: true }).click()
  await page.waitForSelector('.pb-canvas .react-flow')
  const first = join(data, 'Ops week 1')
  expect(JSON.parse(readFileSync(join(first, 'workspace.json'), 'utf8')).name).toBe('Ops: week 1')

  // The same name again (New workspace… in the palette): that folder is taken, so " 2".
  await page.keyboard.press('Control+k')
  await page.keyboard.type('New workspace')
  await page.locator('.pb-palette-row', { hasText: 'New workspace' }).first().click()
  await page.locator('.pb-modal input').fill('Ops: week 1')
  await page.getByRole('button', { name: 'Create workspace', exact: true }).click()
  const second = join(data, 'Ops week 1 2')
  await expect.poll(() => page.evaluate(() => (window as any).__planboard.workspace.getState().root)).toBe(second)
  expect(existsSync(join(second, 'workspace.json'))).toBe(true)
  const settings = await page.evaluate(() => (window as any).pb.app.getSettings())
  expect(settings.lastWorkspace).toBe(second)
  expect(settings.recent.slice(0, 2)).toEqual([second, first])
  expect(await starts()).toEqual([data])

  // A roadmap project's plan-board folder dialog starts there too.
  await page.evaluate(() => (window as any).pb.roadmap.chooseFolder('cdl'))
  expect(await starts()).toEqual([data, data])

  // Settings → Agents: BaseWorks connects AI apps. The tab reads BaseWorks' fields again each time it opens.
  await page.keyboard.press('Control+k')
  await page.keyboard.type('Settings')
  await page.locator('.pb-palette-row', { hasText: 'Settings' }).first().click()
  const agents = page.locator('.pb-settings .pb-agents-tab')
  const connectInSuite = page.getByRole('button', { name: 'Connect in BaseWorks' })
  const reopenAgents = async (fields: Record<string, unknown>): Promise<void> => {
    writeFileSync(settingsFile, JSON.stringify({ ManagedBy: 'BaseWorks', DataFolder: data, ...fields }))
    await page.locator('.pb-settings .pb-tabs button', { hasText: 'GitHub' }).click()
    await page.locator('.pb-settings .pb-tabs button', { hasText: 'Agents' }).click()
  }
  await reopenAgents({})
  await expect(agents).toContainText('Install RoadWorks through BaseWorks to connect AI apps in one click, or copy the setup below')
  await expect(connectInSuite).toHaveCount(0)
  // A BaseWorks before 1.0.5 names Works Connector but not itself.
  const connector = join(data, '..', 'WorksConnector.exe')
  await reopenAgents({ ConnectorPath: connector })
  await expect(agents).toContainText('Update BaseWorks to connect AI apps from its AI apps page.')
  await expect(connectInSuite).toHaveCount(0)
  // BaseWorks 1.0.5+: its own path (a stand-in file, never started here) and the AI apps it last saw.
  const suiteExe = join(data, '..', 'BaseWorks.exe')
  writeFileSync(suiteExe, '')
  await reopenAgents({ ConnectorPath: connector, SuitePath: suiteExe, AiApps: ['Claude Code', 'Codex'] })
  await expect(agents).toContainText('AI apps reach RoadWorks through BaseWorks, which connects them to all your Works apps at once.')
  await expect(agents.locator('.pb-agents-suite')).toContainText('Connected to Claude Code and Codex.')
  await expect(agents.locator('.pb-agents-suite')).toContainText('As BaseWorks last saw it.')
  await expect(connectInSuite).toBeVisible()
  // The button asks main to start that file; an empty stand-in can't start, so it says why and nothing runs.
  await connectInSuite.click()
  await expect(page.locator('.pb-notice')).toContainText("Couldn't open BaseWorks:", { timeout: 5000 })
  await reopenAgents({ ConnectorPath: connector, SuitePath: suiteExe, AiApps: [] })
  await expect(agents.locator('.pb-agents-suite')).toContainText('Not connected to an AI app yet.')
  // The copy-paste setup for any other MCP client stays.
  await expect(agents.locator('summary')).toHaveText('Another MCP client')
  await page.keyboard.press('Escape')
  await closeLikeUser(app)

  // Next start: the last workspace opens as before.
  const again = await launch(userData)
  await again.page.waitForSelector('.pb-canvas .react-flow')
  expect(await again.page.evaluate(() => (window as any).__planboard.workspace.getState().root)).toBe(second)
  await closeLikeUser(again.app)
})

test('the first open shows the welcome tour, never the changelog; What\'s new shows once after an update', async () => {
  test.setTimeout(180_000)
  const version = JSON.parse(readFileSync(join(__dirname, '../../package.json'), 'utf8')).version
  const userData = tmpDir('pb-e2e-ud-')
  const lastSeen = async (page: import('@playwright/test').Page): Promise<string | null> => (await page.evaluate(() => (window as any).pb.app.getSettings())).lastSeenVersion
  const file = join(userData, 'settings.json')
  const record = (v: string | undefined): void => {
    const saved = JSON.parse(readFileSync(file, 'utf8'))
    if (v === undefined) delete saved.lastSeenVersion
    else saved.lastSeenVersion = v
    writeFileSync(file, JSON.stringify(saved, null, 2))
  }

  // A fresh profile: the welcome tour, not What's new. SKIP TOUR records this version.
  let run = await launch(userData, {}, { firstRun: true })
  let tour = run.page.locator('.pb-tour')
  await expect(tour).toBeVisible()
  await expect(tour.locator('.pb-tour-head .title')).toHaveText('Welcome to RoadWorks')
  await expect(tour.locator('.pb-tour-count')).toHaveText(/^1 of [5-7]$/)
  await expect(tour.locator('h2')).toHaveText('Pages along the top')
  await expect(tour).not.toContainText('never shown')
  await expect(tour.getByRole('button', { name: 'Back' })).toHaveCount(0)
  await expect(run.page.locator('.pb-whatsnew')).toHaveCount(0)
  expect(await lastSeen(run.page)).toBeNull()
  await tour.getByRole('button', { name: 'Next' }).click()
  await expect(tour.locator('.pb-tour-count')).toHaveText(/^2 of /)
  await expect(tour.getByRole('button', { name: 'Back' })).toBeVisible()
  await run.page.screenshot({ path: 'test-results/shots/welcome-tour.png' })
  await tour.getByRole('button', { name: 'Skip tour' }).click()
  await expect(tour).toHaveCount(0)
  await expect(run.page.locator('.pb-welcome h1')).toBeVisible()
  await expect.poll(() => lastSeen(run.page)).toBe(version)
  await closeLikeUser(run.app)

  // Next open on the same version: nothing.
  run = await launch(userData)
  await expect(run.page.locator('.pb-welcome h1')).toBeVisible()
  await run.page.waitForTimeout(1500)
  await expect(run.page.locator('.pb-tour')).toHaveCount(0)
  await expect(run.page.locator('.pb-whatsnew')).toHaveCount(0)
  await closeLikeUser(run.app)

  // The same profile as 2.1.0 left it (no version recorded), updated to this one: the tour again, never the
  // changelog. BACK and NEXT page through it; GET STARTED on the last page records this version.
  record(undefined)
  run = await launch(userData)
  tour = run.page.locator('.pb-tour')
  await expect(tour).toBeVisible()
  await expect(run.page.locator('.pb-whatsnew')).toHaveCount(0)
  const steps = Number((await tour.locator('.pb-tour-count').innerText()).split(' of ')[1])
  await tour.getByRole('button', { name: 'Next' }).click()
  await tour.getByRole('button', { name: 'Back' }).click()
  await expect(tour.locator('.pb-tour-count')).toHaveText(`1 of ${steps}`)
  for (let n = 1; n < steps; n++) await tour.getByRole('button', { name: 'Next' }).click()
  await expect(tour.locator('.pb-tour-count')).toHaveText(`${steps} of ${steps}`)
  await expect(tour.getByRole('button', { name: 'Next' })).toHaveCount(0)
  await tour.getByRole('button', { name: 'Get started' }).click()
  await expect(tour).toHaveCount(0)
  await expect.poll(() => lastSeen(run.page)).toBe(version)
  await closeLikeUser(run.app)

  // An update from a recorded older version: What's new, once, exactly as before.
  record('2.1.0')
  run = await launch(userData)
  const dialog = run.page.locator('.pb-whatsnew')
  await expect(dialog.locator('h2')).toHaveText(`What's new in RoadWorks ${version}`)
  // 2.2.0 was skipped since 2.1.0, so its notes are in there too (after any newer ones).
  await expect(dialog).toContainText('The launcher now installs and updates the app.')
  await expect(dialog).not.toContainText('never shown')
  await expect(run.page.locator('.pb-tour')).toHaveCount(0)
  await run.page.screenshot({ path: 'test-results/shots/whats-new.png' })
  await dialog.getByRole('button', { name: 'Got it' }).click()
  await expect(dialog).toHaveCount(0)
  expect(await lastSeen(run.page)).toBe(version)
  await closeLikeUser(run.app)

  // Next start on the same version: not again.
  run = await launch(userData)
  await expect(run.page.locator('.pb-welcome h1')).toBeVisible()
  await run.page.waitForTimeout(1500)
  await expect(run.page.locator('.pb-whatsnew')).toHaveCount(0)
  await closeLikeUser(run.app)
})
