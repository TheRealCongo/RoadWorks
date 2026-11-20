import { _electron as electron, ElectronApplication, Page } from '@playwright/test'
import { existsSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'

export interface Launched {
  app: ElectronApplication
  page: Page
  userData: string
}

export function tmpDir(prefix: string): string {
  return mkdtempSync(join(tmpdir(), prefix))
}

/** A workspace folder path with spaces and non-ASCII characters. */
export function workspaceDir(): string {
  const d = join(tmpDir('pb-e2e-ws-'), 'My Boards', 'Оперативные')
  mkdirSync(d, { recursive: true })
  return d
}

const VERSION: string = JSON.parse(readFileSync(join(__dirname, '../../package.json'), 'utf8')).version

/**
 * Launches the built app with an isolated userData dir (and extra environment, if any).
 * A profile without settings.json has seen this version (no welcome tour, no What's new) unless `firstRun` is set.
 */
export async function launch(userData?: string, env: Record<string, string> = {}, opts: { firstRun?: boolean } = {}): Promise<Launched> {
  const dir = userData ?? tmpDir('pb-e2e-ud-')
  const settings = join(dir, 'settings.json')
  if (!opts.firstRun && !existsSync(settings)) writeFileSync(settings, JSON.stringify({ lastSeenVersion: VERSION }))
  // RW_E2E=1 keeps the window off the desktop (src/main/window.ts); --mute-audio keeps the speakers silent while
  // audio and video still play inside the app.
  const app = await electron.launch({
    args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--mute-audio', join(__dirname, '../../out/main/index.js'), `--user-data-dir=${dir}`],
    env: { ...process.env, RW_E2E: '1', ...env }
  })
  const page = await app.firstWindow()
  await page.waitForLoadState('domcontentloaded')
  await page.setViewportSize({ width: 1440, height: 900 }).catch(() => {})
  return { app, page, userData: dir }
}

export async function createWorkspace(page: Page, dir: string, name = 'E2E'): Promise<void> {
  await page.waitForFunction(() => !!(window as any).__planboard)
  await page.evaluate(([d, n]) => (window as any).__planboard.open(d, n), [dir, name])
  await page.waitForSelector('.pb-canvas .react-flow')
}

export async function boardJson(page: Page): Promise<any> {
  return page.evaluate(() => {
    const s = (window as any).__planboard.workspace.getState()
    return s.boards[s.currentBoardId]
  })
}

/** Closes the app the way a user does (window close button), so the save-on-close path runs. */
export async function closeLikeUser(app: ElectronApplication): Promise<void> {
  const exited = new Promise<void>((resolve) => app.once('close', () => resolve()))
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach((w) => w.close())).catch(() => {})
  const timeout = new Promise<'timeout'>((r) => setTimeout(() => r('timeout'), 10000))
  if ((await Promise.race([exited, timeout])) === 'timeout') await app.close()
}
