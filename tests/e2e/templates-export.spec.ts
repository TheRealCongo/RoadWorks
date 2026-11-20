import { test, expect } from '@playwright/test'
import { existsSync, statSync, readFileSync, mkdtempSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { launch, createWorkspace, workspaceDir } from './helpers'

test('every built-in template creates a board without errors', async () => {
  const { app, page } = await launch()
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await createWorkspace(page, workspaceDir(), 'Templates')
  await page.locator('[data-page-tab="templates"]').click()
  await expect(page.locator('.tpl-card')).toHaveCount(6)
  const names = await page.locator('.tpl-card .tpl-name').allInnerTexts()
  for (const name of names) {
    await page.evaluate(() => {
      const s = (window as any).__planboard.workspace.getState()
      s.navigate(s.meta.rootBoardId)
      s.setView('templates')
    })
    await page.locator('.tpl-card', { hasText: name }).locator('.tpl-use').click()
    await expect(page.locator('.pb-canvas .react-flow')).toBeVisible()
    await page.waitForTimeout(600)
    const n = await page.evaluate(() => {
      const s = (window as any).__planboard.workspace.getState()
      return s.boards[s.currentBoardId].nodes.length
    })
    expect(n, name).toBeGreaterThan(2)
  }
  await page.screenshot({ path: 'test-results/shots/template-last.png' })
  const boardCount = await page.evaluate(() => Object.keys((window as any).__planboard.workspace.getState().boards).length)
  expect(boardCount).toBe(7)
  expect(errors, errors.join('\n')).toEqual([])
  await app.close()
})

test('export PNG, PDF, Markdown and a board package', async () => {
  const out = mkdtempSync(join(tmpdir(), 'pb-export-'))
  const { app, page } = await launch()
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await createWorkspace(page, workspaceDir(), 'Export')
  // Build content from the OPORD template so there are frames.
  await page.locator('[data-page-tab="templates"]').click()
  await page.locator('.tpl-card', { hasText: 'OPORD' }).locator('.tpl-use').click()
  await page.waitForTimeout(800)
  // Stub save dialogs: main returns our chosen path (and allows writing to it).
  await app.evaluate(({ dialog }, dir) => {
    let i = 0
    dialog.showSaveDialog = (async (_w: unknown, opts: { defaultPath?: string }) => ({ canceled: false, filePath: `${dir}/${i++}-${(opts?.defaultPath ?? 'out').replace(/[\\/]/g, '_')}` })) as never
  }, out)
  for (const [cmd, ext] of [['export.png', 'png'], ['export.md', 'md'], ['export.package', 'roadworks']] as const) {
    await page.evaluate((c) => {
      const p = (window as any).__planboard
      return p.runCommand(c)
    }, cmd)
    try {
      await expect.poll(() => require('fs').readdirSync(out).filter((f: string) => f.endsWith('.' + ext)).length, { timeout: 30000 }).toBe(1)
    } catch (e) {
      console.log('NOTICES', await page.locator('.pb-notice').allInnerTexts(), require('fs').readdirSync(out))
      throw e
    }
  }
  // PDF through the dialog
  await page.evaluate(() => (window as any).__planboard.runCommand('export.pdf'))
  await page.getByRole('button', { name: 'Export PDF' }).click()
  await expect.poll(() => require('fs').readdirSync(out).filter((f: string) => f.endsWith('.pdf')).length, { timeout: 60000 }).toBe(1)
  const files = require('fs').readdirSync(out) as string[]
  for (const f of files) expect(statSync(join(out, f)).size, f).toBeGreaterThan(200)
  const pdf = readFileSync(join(out, files.find((f) => f.endsWith('.pdf'))!))
  expect(pdf.subarray(0, 4).toString()).toBe('%PDF')
  const { PDFDocument } = await import('pdf-lib')
  expect((await PDFDocument.load(pdf)).getPageCount()).toBe(5)
  const md = readFileSync(join(out, files.find((f) => f.endsWith('.md'))!), 'utf8')
  expect(md).toContain('## 1. Situation')
  expect(md).toContain('Enemy forces')
  const png = readFileSync(join(out, files.find((f) => f.endsWith('.png'))!))
  expect(png.subarray(1, 4).toString()).toBe('PNG')
  expect(errors, errors.join('\n')).toEqual([])
  expect(existsSync(out)).toBe(true)
  await app.close()
})
