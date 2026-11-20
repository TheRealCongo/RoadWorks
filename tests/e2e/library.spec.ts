import { test, expect, Page } from '@playwright/test'
import { mkdirSync, writeFileSync, existsSync } from 'fs'
import { join } from 'path'
import { launch, createWorkspace, workspaceDir, boardJson, closeLikeUser, tmpDir } from './helpers'

// A 16 x 16 opaque red PNG.
const PNG16 = 'iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAIAAACQkWg2AAAAGklEQVR4nGP4z8BAEmIY1TCqYVTDqIbhqgEAYmL/AXfgmEcAAAAASUVORK5CYII='

const nodesOf = async (page: Page, type: string) => (await boardJson(page)).nodes.filter((n: any) => n.type === type)

test('library: icon sets, search, folder import with auto-tags, glyphs, SVG paste, persistence', async () => {
  test.setTimeout(180_000)
  const ws = workspaceDir()
  let { app, page, userData } = await launch()
  await createWorkspace(page, ws, 'Library')

  // 1. I opens the panel; the starter glyphs get made on first open.
  await page.locator('.react-flow__pane').click({ position: { x: 600, y: 400 } })
  await page.keyboard.press('i')
  const panel = page.locator('.pb-sidepanel[data-panel="library"]')
  await expect(panel).toBeVisible()
  const glyphList = () => page.evaluate(async () => (await (window as any).pb.library.list('mine')).filter((i: any) => i.collection === 'RoadWorks Glyphs'))
  await expect.poll(async () => (await glyphList()).length, { timeout: 90_000 }).toBe(48)
  await expect(panel.locator('.pb-lib-progress')).toHaveCount(0, { timeout: 10_000 })
  const glyphs = await glyphList()
  expect(glyphs.length).toBe(48)
  expect(glyphs.every((g: any) => g.w === 32 && g.h === 32 && g.pixel)).toBe(true)

  // The Tabler set lists icons.
  await panel.locator('[data-collection="set:tabler"]').click()
  await expect(panel.locator('.pb-lib-tile').first()).toBeVisible()

  // 2. Search "flag" across everything and click the first icon tile.
  await panel.locator('[data-collection="all"]').click()
  await panel.getByLabel('Search the library').fill('flag')
  const firstIcon = panel.locator('.pb-lib-tile[data-name*="flag"]').first()
  await expect(firstIcon).toBeVisible()
  await firstIcon.click()
  await expect.poll(async () => (await nodesOf(page, 'icon')).length).toBe(1)
  const [icon] = await nodesOf(page, 'icon')
  expect(icon.data.ref.kind).toBe('icon')
  await expect(page.locator(`.react-flow__node[data-id="${icon.id}"] img`)).toHaveAttribute('src', /^data:image\/svg\+xml/)

  // 3. Import a folder: folder names become the collection and tags; small images are pixel art.
  const src = join(tmpDir('pb-lib-'), 'Team Icons')
  mkdirSync(join(src, 'vehicles'), { recursive: true })
  writeFileSync(join(src, 'vehicles', 'red-truck.png'), Buffer.from(PNG16, 'base64'))
  const added = await page.evaluate((p) => (window as any).pb.library.importPaths([p], 'mine'), src)
  expect(added).toHaveLength(1)
  expect(added[0].collection).toBe('Team Icons')
  expect(added[0].tags).toEqual(expect.arrayContaining(['vehicles', 'pixel', 'red', 'truck']))

  // Reopen the panel so it lists the import, then place it.
  await page.keyboard.press('i')
  await page.keyboard.press('i')
  await panel.getByLabel('Search the library').fill('')
  await panel.locator('[data-collection="col:mine:Team Icons"]').click()
  await panel.locator('.pb-lib-tile[data-name="red-truck"]').click()
  await expect.poll(async () => (await nodesOf(page, 'icon')).filter((n: any) => n.data.ref.kind === 'asset').length).toBe(1)
  const placed = (await nodesOf(page, 'icon')).find((n: any) => n.data.ref.kind === 'asset')
  expect(placed.data.ref.pixel).toBe(true)
  expect(existsSync(join(ws, 'assets', `${placed.data.ref.asset.id}.png`))).toBe(true)

  // A drop from the panel lands at the drop point.
  await page.evaluate(() => {
    const dt = new DataTransfer()
    dt.setData('application/x-planboard-library', JSON.stringify({ kind: 'icon', set: 'tabler', name: 'map-pin' }))
    const pane = document.querySelector('.react-flow__pane') as HTMLElement
    const r = pane.getBoundingClientRect()
    pane.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, clientX: r.left + 300, clientY: r.top + 300, bubbles: true, cancelable: true }))
  })
  await expect.poll(async () => (await nodesOf(page, 'icon')).some((n: any) => n.data.ref.name === 'map-pin')).toBe(true)

  // 4. Make a glyph from a Tabler icon through the tile menu.
  await panel.locator('[data-collection="set:tabler"]').click()
  await panel.getByLabel('Search the library').fill('anchor')
  await panel.locator('.pb-lib-tile[data-name="anchor"]').first().click({ button: 'right' })
  await page.locator('.pb-menu').getByText('Make glyph', { exact: true }).click()
  await expect.poll(async () => page.evaluate(async () => (await (window as any).pb.library.list('mine')).filter((i: any) => i.collection === 'RoadWorks Glyphs').length)).toBe(49)

  // 5. Pasted SVG becomes a sanitised graphic.
  await page.locator('.react-flow__pane').click({ position: { x: 300, y: 600 } })
  await page.evaluate(() => {
    const dt = new DataTransfer()
    dt.setData('text/plain', '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10" fill="red"/><script>alert(1)</script></svg>')
    window.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }))
  })
  await expect.poll(async () => (await nodesOf(page, 'graphic')).length).toBe(1)
  const [g] = await nodesOf(page, 'graphic')
  expect(g.data.svg).toContain('<rect')
  expect(g.data.svg).not.toContain('script')
  await expect(page.locator(`.react-flow__node[data-id="${g.id}"] svg rect`)).toHaveCount(1)

  // 6. NATO symbol.
  await panel.locator('[data-collection="nato"]').click()
  await panel.getByRole('button', { name: 'Place symbol' }).click()
  await expect.poll(async () => (await nodesOf(page, 'icon')).length).toBe(4)

  // 7. Reload: everything persists and renders.
  await closeLikeUser(app)
  ;({ app, page } = await launch(userData))
  await page.waitForSelector('.pb-canvas .react-flow')
  expect(await nodesOf(page, 'icon')).toHaveLength(4)
  await expect(page.locator(`.react-flow__node[data-id="${placed.id}"] img`)).toHaveAttribute('src', /^pb-asset:/)
  await expect(page.locator(`.react-flow__node[data-id="${icon.id}"] img`)).toHaveAttribute('src', /^data:image\/svg/, { timeout: 10_000 })
  await app.close()
})
