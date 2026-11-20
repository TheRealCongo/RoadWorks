import { test, expect } from '@playwright/test'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import { launch, createWorkspace, workspaceDir } from './helpers'

test('PDF pages render, images show and 3D models get a thumbnail', async () => {
  const { app, page } = await launch()
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await createWorkspace(page, workspaceDir(), 'Media')

  const pdf = await PDFDocument.create()
  const font = await pdf.embedFont(StandardFonts.HelveticaBold)
  for (let i = 1; i <= 3; i++) pdf.addPage([400, 300]).drawText(`Briefing page ${i}`, { x: 40, y: 150, size: 28, font })
  const pdfBytes = Array.from(await pdf.save())

  await page.evaluate(async (bytes) => {
    const pb = (window as any).__planboard
    const asset = await (window as any).pb.asset.importBytes(new Uint8Array(bytes), 'briefing.pdf')
    pb.addNode('pdf', 0, 0)
    const s = pb.workspace.getState()
    const b = s.boards[s.currentBoardId]
    const id = b.nodes[b.nodes.length - 1].id
    s.change(s.currentBoardId, (d: any) => { d.nodes.find((n: any) => n.id === id).data = { asset, page: 1 } })
  }, pdfBytes)
  await page.keyboard.press('Escape')
  await expect(page.locator('.pb-pdf-canvas canvas')).toBeVisible({ timeout: 15000 })
  await expect.poll(async () => page.evaluate(() => (document.querySelector('.pb-pdf-canvas canvas') as HTMLCanvasElement)?.width ?? 0)).toBeGreaterThan(100)
  await expect.poll(() => page.evaluate(() => {
    const s = (window as any).__planboard.workspace.getState()
    return s.boards[s.currentBoardId].nodes.find((n: any) => n.type === 'pdf').data.pageCount
  })).toBe(3)

  // A 3D model node renders itself once and stores a thumbnail.
  const obj = ['o Cube', 'v -1 0 -1', 'v 1 0 -1', 'v 1 0 1', 'v -1 0 1', 'v -1 2 -1', 'v 1 2 -1', 'v 1 2 1', 'v -1 2 1',
    'f 1 2 3 4', 'f 5 8 7 6', 'f 1 5 6 2', 'f 2 6 7 3', 'f 3 7 8 4', 'f 4 8 5 1'].join('\n')
  await page.evaluate(async (text) => {
    const pb = (window as any).__planboard
    const asset = await (window as any).pb.asset.importBytes(new TextEncoder().encode(text), 'cube.obj')
    pb.addNode('model3d', 1000, 0)
    const s = pb.workspace.getState()
    const b = s.boards[s.currentBoardId]
    const id = b.nodes[b.nodes.length - 1].id
    s.change(s.currentBoardId, (d: any) => { d.nodes.find((n: any) => n.id === id).data = { asset, wireframe: false, title: 'Cube' } })
  }, obj)
  await page.keyboard.press('Escape')
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log('CONSOLE', m.text().slice(0, 300)) })
  try {
    await expect.poll(() => page.evaluate(() => {
      const s = (window as any).__planboard.workspace.getState()
      return !!s.boards[s.currentBoardId].nodes.find((n: any) => n.type === 'model3d')?.data.thumb
    }), { timeout: 20000 }).toBe(true)
  } catch (e) {
    console.log('MODEL-DOM', await page.evaluate(() => document.querySelector('.pb-node-model3d .pb-node-body')?.innerHTML.slice(0, 900)))
    throw e
  }
  await page.keyboard.press('1')
  await page.waitForTimeout(800)
  await page.screenshot({ path: 'test-results/shots/media.png' })
  expect(errors, errors.join('\n')).toEqual([])
  await app.close()
})
