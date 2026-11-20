import { test, expect } from '@playwright/test'
import { readdirSync, statSync, readFileSync } from 'fs'
import { join } from 'path'
import { launch, createWorkspace, workspaceDir, closeLikeUser } from './helpers'

test('a pasted 20 MB image is stored once as a file, not inside the board', async () => {
  const ws = workspaceDir()
  const { app, page } = await launch()
  await createWorkspace(page, ws, 'Assets')
  await page.evaluate(async () => {
    // A real 1x1 PNG followed by 20 MB of padding (PNG decoders ignore trailing data).
    const head = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0))
    const big = new Uint8Array(20 * 1024 * 1024)
    big.set(head, 0)
    const file = new File([big], 'big.png', { type: 'image/png' })
    const dt = new DataTransfer()
    dt.items.add(file)
    const ev = new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })
    window.dispatchEvent(ev)
  })
  // A file is written as <name>.tmp and renamed when it is complete: count only finished assets, not the staging file.
  const finished = (): string[] => readdirSync(join(ws, 'assets')).filter((f) => !f.endsWith('.tmp'))
  await expect.poll(() => finished().length, { timeout: 20000 }).toBe(1)
  const asset = finished()[0]
  expect(asset).toMatch(/^[0-9a-f]{64}\.png$/)
  expect(statSync(join(ws, 'assets', asset)).size).toBe(20 * 1024 * 1024)
  expect(readdirSync(join(ws, 'assets'))).toEqual([asset])
  await expect.poll(async () => page.evaluate(() => {
    const s = (window as any).__planboard.workspace.getState()
    return s.boards[s.currentBoardId].nodes.filter((n: any) => n.type === 'image').length
  })).toBe(1)
  await closeLikeUser(app)
  const boards = readdirSync(join(ws, 'boards'))
  for (const f of boards) expect(statSync(join(ws, 'boards', f)).size, f).toBeLessThan(10 * 1024)
  expect(boards.map((f) => readFileSync(join(ws, 'boards', f), 'utf8')).join('')).toContain(asset.slice(0, 64))
})
