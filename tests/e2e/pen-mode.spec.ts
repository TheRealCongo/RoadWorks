import { test, expect, Page, Locator } from '@playwright/test'
import { launch, createWorkspace, workspaceDir, boardJson } from './helpers'

const strokes = async (page: Page) => (await boardJson(page)).strokes as any[]
const tool = (page: Page) => page.evaluate(() => (window as any).__planboard.workspace.getState().tool as string)

/** Board point -> screen point on the canvas. */
async function screen(page: Page, x: number, y: number): Promise<{ x: number; y: number }> {
  return page.evaluate(([bx, by]) => {
    const el = document.querySelector('.pb-canvas .react-flow') as HTMLElement
    const r = el.getBoundingClientRect()
    const t = (document.querySelector('.react-flow__viewport') as HTMLElement).style.transform
    const m = /translate\(([-\d.]+)px, ([-\d.]+)px\) scale\(([-\d.]+)\)/.exec(t)!
    return { x: r.left + Number(m[1]) + bx * Number(m[3]), y: r.top + Number(m[2]) + by * Number(m[3]) }
  }, [x, y])
}

/** One wobbly left-to-right gesture, the same every time. */
async function wobble(page: Page, y: number): Promise<void> {
  const pts: [number, number][] = [[100, y], [150, y + 12], [200, y - 10], [250, y + 12], [300, y]]
  const first = await screen(page, ...pts[0])
  await page.mouse.move(first.x, first.y)
  await page.mouse.down()
  for (const p of pts.slice(1)) {
    const q = await screen(page, ...p)
    await page.mouse.move(q.x, q.y, { steps: 4 })
  }
  await page.mouse.up()
}

/** The name the style bar starts with ('' when there is no style bar). */
const barTool = (page: Page) => page.locator('.pb-stylebar .pb-stylebar-tool')
/** The icon drawing of a button, so two buttons can be compared without knowing the icon set. */
const iconOf = (button: Locator): Promise<string> => button.locator('svg').first().innerHTML()

test('the style bar names the armed tool, the Shapes button shows the armed shape, and Shift+L is the way back to Line', async () => {
  const { app, page } = await launch()
  await createWorkspace(page, workspaceDir(), 'Pen mode')
  const rail = page.getByRole('toolbar', { name: 'Tools' })
  const shapes = rail.getByRole('button', { name: 'Shapes', exact: true })

  // Straight lines come from the Line tool in the Shapes flyout, whose entry names its key.
  const genericIcon = await iconOf(shapes)
  await shapes.click()
  const lineEntry = rail.locator('button[aria-label^="Line"]')
  await expect.soft(lineEntry).toHaveAttribute('aria-label', 'Line (Shift+L)')
  const lineIcon = await iconOf(lineEntry)
  expect(lineIcon).not.toBe(genericIcon)
  await lineEntry.click()
  expect(await tool(page)).toBe('line')
  await expect(barTool(page)).toHaveText('Line')
  // The style bar starts with the tool: its name and icon come before the colours.
  expect(await page.evaluate(() => document.querySelector('.pb-stylebar')?.firstElementChild?.className)).toContain('pb-stylebar-tool')
  expect(await iconOf(barTool(page))).toBe(lineIcon)
  // Once a shape is armed the Shapes button carries that shape's icon, not the generic one.
  expect(await iconOf(shapes)).toBe(lineIcon)
  await wobble(page, 200)
  let st = await strokes(page)
  expect(st).toHaveLength(1)
  expect(st[0].kind).toBe('line')
  expect(st[0].points).toHaveLength(2)

  // One stray key with the canvas focused (no text box open) and the same gesture scribbles, as before ...
  await page.keyboard.press('p')
  expect(await tool(page)).toBe('pen')
  // ... but the style bar now says which tool is armed, and the Shapes button has gone back to the generic icon.
  await expect(barTool(page)).toHaveText('Pen')
  expect(await iconOf(barTool(page))).toBe(await iconOf(rail.getByRole('button', { name: 'Pen (P)' })))
  expect(await iconOf(shapes)).toBe(genericIcon)
  await wobble(page, 300)
  st = await strokes(page)
  expect(st).toHaveLength(2)
  expect(st[1].kind).toBe('pen')
  expect(st[1].points.length).toBeGreaterThan(8)

  // Shift+L is the way back to Line: the bar and the Shapes button follow, and the next gesture is a 2-point line.
  await page.keyboard.press('Shift+L')
  expect(await tool(page)).toBe('line')
  await expect(barTool(page)).toHaveText('Line')
  expect(await iconOf(shapes)).toBe(lineIcon)
  await wobble(page, 400)
  st = await strokes(page)
  expect(st).toHaveLength(3)
  expect(st[2].kind).toBe('line')
  expect(st[2].points).toHaveLength(2)

  // Plain L stays the lasso (no style bar), Alt does not stop a tool letter from working (not changed).
  await page.keyboard.press('l')
  expect(await tool(page)).toBe('lasso')
  await expect(page.locator('.pb-stylebar')).toHaveCount(0)
  await page.keyboard.press('Escape')
  expect(await tool(page)).toBe('select')
  await page.keyboard.press('Alt+p')
  expect(await tool(page)).toBe('pen')
  await expect(barTool(page)).toHaveText('Pen')

  // The Shortcuts sheet names the keys.
  await page.keyboard.press('?')
  const sheet = page.getByRole('dialog', { name: 'Keyboard shortcuts' })
  await expect(sheet).toBeVisible()
  await expect(sheet.locator('dl > div', { has: page.locator('dt', { hasText: /^Shift L$/ }) })).toContainText('Line')
  await expect(sheet.locator('dl > div', { has: page.locator('dt', { hasText: /^L$/ }) })).toContainText('Lasso')
  await expect(sheet).toContainText('15 degrees')
  await app.close()
})

test('typing a word with the canvas focused flips the tool by its last tool letter', async () => {
  const { app, page } = await launch()
  await createWorkspace(page, workspaceDir(), 'Pen keys')
  const rail = page.getByRole('toolbar', { name: 'Tools' })
  await rail.getByRole('button', { name: 'Shapes' }).click()
  await rail.locator('button[aria-label^="Line"]').click()
  expect(await tool(page)).toBe('line')
  // A word typed where no text box has focus: P, then E.
  await page.keyboard.type('pe')
  expect(await tool(page)).toBe('eraser')
  // Capitals count too.
  await page.keyboard.press('Shift+P')
  expect(await tool(page)).toBe('pen')
  await page.keyboard.press('h')
  expect(await tool(page)).toBe('highlighter')
  // Clicking the lit tool again puts the select tool back.
  await rail.getByRole('button', { name: 'Highlighter (H)' }).click()
  expect(await tool(page)).toBe('select')
  await app.close()
})
