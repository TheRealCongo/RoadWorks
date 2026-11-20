import { test, expect, type ElectronApplication } from '@playwright/test'
import { spawn } from 'child_process'
import { existsSync, readFileSync, writeFileSync } from 'fs'
import { join } from 'path'
import { launch, createWorkspace, workspaceDir, tmpDir } from './helpers'

// BaseWorks quits RoadWorks before an update with `RoadWorks.exe --quit`.
const ELECTRON: string = require('electron')
const MAIN = join(__dirname, '../../out/main/index.js')
const VERSION: string = JSON.parse(readFileSync(join(__dirname, '../../package.json'), 'utf8')).version

test('a --quit launch with RoadWorks closed exits at once and starts nothing', async () => {
  const userData = tmpDir('pb-e2e-quit-')
  const code = await new Promise<number | null>((resolve, reject) => {
    const p = spawn(ELECTRON, ['--no-sandbox', '--mute-audio', MAIN, '--quit', `--user-data-dir=${userData}`], { env: { ...process.env, RW_E2E: '1' }, windowsHide: true, stdio: 'ignore' })
    const t = setTimeout(() => {
      p.kill()
      reject(new Error('the --quit launch was still running after 15 s'))
    }, 15_000)
    p.on('exit', (c) => {
      clearTimeout(t)
      resolve(c)
    })
  })
  expect(code).toBe(0)
  // None of RoadWorks ran: no settings, no agent server.
  expect(existsSync(join(userData, 'settings.json'))).toBe(false)
  expect(existsSync(join(userData, 'agent.json'))).toBe(false)
})

test('--quit makes a running RoadWorks set to close to the tray save and quit', async () => {
  const userData = tmpDir('pb-e2e-ud-')
  writeFileSync(join(userData, 'settings.json'), JSON.stringify({ lastSeenVersion: VERSION, closeToTray: true }))
  let { app, page } = await launch(userData)
  await createWorkspace(page, workspaceDir(), 'Quit')
  await page.getByRole('button', { name: 'Title' }).click()
  await page.keyboard.type('Saved by --quit')

  // What BaseWorks' window close did: with close to tray on, RoadWorks only hides and keeps running.
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close())
  await expect.poll(() => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map((w) => w.isVisible()))).toEqual([false])

  await quitFromSuite(app)

  // Saved before it quit. (Close to tray is still on, so this copy is quit the same way.)
  ;({ app, page } = await launch(userData))
  await page.waitForSelector('.pb-canvas .react-flow')
  await expect(page.locator('.pb-title h1')).toHaveText('Saved by --quit')
  await quitFromSuite(app)
})

/** A second launch with --quit. Test runs have no single-instance lock, so its event is delivered directly. */
async function quitFromSuite(app: ElectronApplication): Promise<void> {
  const exited = new Promise<void>((resolve) => app.once('close', () => resolve()))
  await app.evaluate(({ app: a }) => void a.emit('second-instance', {}, ['RoadWorks.exe', '--quit'], '', { hidden: false, quit: true })).catch(() => {})
  await exited
}
