import { test, expect, Page } from '@playwright/test'
import { launch, createWorkspace, workspaceDir, boardJson, closeLikeUser } from './helpers'

const strokes = async (page: Page) => (await boardJson(page)).strokes as any[]
const tool = (page: Page, t: string) => page.evaluate((x) => (window as any).__planboard.workspace.getState().setTool(x), t)

/** Board point -> screen point on the canvas. */
async function screen(page: Page, x: number, y: number): Promise<{ x: number; y: number }> {
  return page.evaluate(([bx, by]) => {
    const vp = (window as any).__planboard.workspace.getState()
    const el = document.querySelector('.pb-canvas .react-flow') as HTMLElement
    const r = el.getBoundingClientRect()
    const t = (document.querySelector('.react-flow__viewport') as HTMLElement).style.transform
    const m = /translate\(([-\d.]+)px, ([-\d.]+)px\) scale\(([-\d.]+)\)/.exec(t)!
    void vp
    return { x: r.left + Number(m[1]) + bx * Number(m[3]), y: r.top + Number(m[2]) + by * Number(m[3]) }
  }, [x, y])
}

async function drag(page: Page, from: [number, number], to: [number, number]): Promise<void> {
  const a = await screen(page, ...from)
  const b = await screen(page, ...to)
  await page.mouse.move(a.x, a.y)
  await page.mouse.down()
  await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 4 })
  await page.mouse.move(b.x, b.y, { steps: 4 })
  await page.mouse.up()
}

test('shapes, selection, transform, text, lasso, behind nodes and partial erase', async () => {
  const ws = workspaceDir()
  let { app, page, userData } = await launch()
  await createWorkspace(page, ws, 'Draw')

  // 1. Star from the shapes flyout.
  await page.getByRole('button', { name: 'Shapes' }).click()
  await page.getByRole('button', { name: 'Star' }).click()
  await drag(page, [100, 100], [220, 220])
  let st = await strokes(page)
  expect(st).toHaveLength(1)
  expect(st[0].kind).toBe('star')

  // 2. Select it by clicking its outline, delete, undo.
  await tool(page, 'select')
  const top = await screen(page, 160, 101)
  await page.mouse.click(top.x, top.y)
  await expect(page.getByTestId('stroke-selection')).toBeVisible()
  await page.keyboard.press('Delete')
  expect(await strokes(page)).toHaveLength(0)
  await page.keyboard.press('Control+z')
  expect(await strokes(page)).toHaveLength(1)

  // 3. A rectangle, selected by its edge and dragged 100 px.
  await page.keyboard.press('Escape')
  await tool(page, 'rect')
  await drag(page, [400, 100], [500, 180])
  await tool(page, 'select')
  const edge = await screen(page, 400, 140)
  await page.mouse.click(edge.x, edge.y)
  await drag(page, [400, 140], [500, 140])
  st = await strokes(page)
  const rect = st.find((s: any) => s.kind === 'rect')
  expect(Math.round(Math.min(rect.points[0][0], rect.points[1][0]))).toBeGreaterThanOrEqual(490)

  // 4. Text tool.
  await page.keyboard.press('Escape')
  await tool(page, 'text')
  const tp = await screen(page, 100, 400)
  await page.mouse.click(tp.x, tp.y)
  await page.keyboard.type('Objective')
  await page.keyboard.press('Enter')
  st = await strokes(page)
  expect(st.find((s: any) => s.kind === 'text')?.text).toBe('Objective')

  // 5. Lasso around the star and the text.
  await tool(page, 'lasso')
  const pts: [number, number][] = [[60, 60], [300, 60], [300, 470], [60, 470]]
  const p0 = await screen(page, ...pts[0])
  await page.mouse.move(p0.x, p0.y)
  await page.mouse.down()
  for (const p of [...pts.slice(1), pts[0]]) {
    const q = await screen(page, ...p)
    await page.mouse.move(q.x, q.y, { steps: 6 })
  }
  await page.mouse.up()
  const sel = await page.evaluate(() => (window as any).__planboard.workspace.getState().strokeSelection)
  const ids = (await strokes(page)).filter((s: any) => s.kind === 'star' || s.kind === 'text').map((s: any) => s.id)
  expect([...sel].sort()).toEqual([...ids].sort())

  // 6. Behind nodes: a filled shape under a note card is drawn below it.
  await page.keyboard.press('Escape')
  await page.evaluate(() => {
    const s = (window as any).__planboard.workspace.getState()
    s.change(s.currentBoardId, (b: any) => { b.nodes.push({ id: 'card', type: 'sticky', x: 700, y: 300, w: 200, h: 160, z: 1, dataVersion: 1, data: { text: 'Over', colorIdx: 1 } }) })
  })
  await tool(page, 'rect')
  await page.evaluate(() => (window as any).__planboard.workspace.getState().setDrawStyle({ penFill: '#e5605a' }))
  await drag(page, [680, 280], [920, 480])
  await tool(page, 'select')
  const backRect = (await strokes(page)).at(-1)
  await page.evaluate((id) => (window as any).__planboard.workspace.getState().setStrokeSelection([id]), backRect.id)
  await page.getByRole('button', { name: 'Behind nodes' }).click()
  expect((await strokes(page)).find((s: any) => s.id === backRect.id).behind).toBe(true)
  await page.evaluate(() => (window as any).__planboard.workspace.getState().setStrokeSelection([]))
  const mid = await screen(page, 800, 380)
  const onTop = await page.evaluate(([x, y]) => (document.elementFromPoint(x, y) as HTMLElement)?.closest('.react-flow__node')?.getAttribute('data-id'), [mid.x, mid.y])
  expect(onTop).toBe('card')
  expect(await page.locator('.pb-strokes-behind path').count()).toBeGreaterThan(0)

  // 7. Partial erase splits a pen stroke.
  await page.keyboard.press('Escape')
  await page.evaluate(() => {
    const s = (window as any).__planboard.workspace.getState()
    s.change(s.currentBoardId, (b: any) => {
      b.strokes.push({ id: 'pen1', kind: 'pen', points: Array.from({ length: 41 }, (_, i) => [100 + i * 5, 700, 0.5]), color: '#fff', size: 4, opacity: 1 })
    })
  })
  await tool(page, 'eraser')
  await page.getByRole('button', { name: 'Partial' }).click()
  await drag(page, [200, 680], [200, 720])
  st = await strokes(page)
  expect(st.filter((s: any) => s.kind === 'pen')).toHaveLength(2)

  // 8. Everything survives a restart.
  await closeLikeUser(app)
  ;({ app, page } = await launch(userData))
  await page.waitForSelector('.pb-canvas .react-flow')
  st = await strokes(page)
  expect(st.find((s: any) => s.kind === 'text')?.fontSize).toBe(20)
  expect(st.find((s: any) => s.id === backRect.id)).toMatchObject({ behind: true, fill: '#e5605a' })
  await app.close()
})

test('a lasso keeps every point when many pointer moves arrive before the page has redrawn', async () => {
  const { app, page } = await launch()
  await createWorkspace(page, workspaceDir(), 'Lasso burst')
  await page.evaluate(() => {
    const s = (window as any).__planboard.workspace.getState()
    s.change(s.currentBoardId, (b: any) => {
      b.strokes.push({ id: 'star1', kind: 'star', points: [[100, 100, 0.5], [220, 220, 0.5]], color: '#f2c14e', size: 4, opacity: 1 })
      b.strokes.push({ id: 'text1', kind: 'text', points: [[100, 400, 0.5]], color: '#f2c14e', size: 1, opacity: 1, text: 'Objective', fontSize: 20 })
    })
  })
  await tool(page, 'lasso')
  const pts: [number, number][] = [[60, 60], [300, 60], [300, 470], [60, 470], [60, 60]]
  const path: { x: number; y: number }[] = []
  for (let i = 1; i < pts.length; i++) {
    for (let k = 1; k <= 6; k++) {
      const a = pts[i - 1]
      const b = pts[i]
      path.push(await screen(page, a[0] + ((b[0] - a[0]) * k) / 6, a[1] + ((b[1] - a[1]) * k) / 6))
    }
  }
  const p0 = await screen(page, ...pts[0])
  await page.evaluate(() => window.addEventListener('pointerdown', (e) => ((window as any).__pid = e.pointerId), { once: true, capture: true }))
  await page.mouse.move(p0.x, p0.y)
  await page.mouse.down()
  // The moves of one stretch of the drag arrive together, as they do when the page is busy and has no time to redraw
  // between them: the page must still end up with the whole path.
  await page.evaluate((moves) => {
    const target = document.querySelector('.pb-draw-capture') as HTMLElement
    const pointerId = (window as any).__pid as number
    for (const m of moves) {
      target.dispatchEvent(new PointerEvent('pointermove', { pointerId, pointerType: 'mouse', isPrimary: true, buttons: 1, clientX: m.x, clientY: m.y, bubbles: true, cancelable: true }))
    }
  }, path)
  const last = path[path.length - 1]
  await page.mouse.move(last.x, last.y)
  await page.mouse.up()
  const sel = await page.evaluate(() => (window as any).__planboard.workspace.getState().strokeSelection)
  expect([...sel].sort()).toEqual(['star1', 'text1'])
  await app.close()
})

test('a pen or highlighter stroke keeps every point when many pointer moves arrive before the page has redrawn', async () => {
  const { app, page } = await launch()
  await createWorkspace(page, workspaceDir(), 'Pen burst')
  for (const [name, y] of [['pen', 200], ['highlighter', 400]] as const) {
    await tool(page, name)
    // A wave of 24 steps, each well over the pen's own 0.8 px filter apart.
    const path: { x: number; y: number }[] = []
    for (let i = 1; i <= 24; i++) path.push(await screen(page, 100 + i * 12, y + Math.round(Math.sin(i / 2) * 30)))
    const p0 = await screen(page, 100, y)
    await page.evaluate(() => window.addEventListener('pointerdown', (e) => ((window as any).__pid = e.pointerId), { once: true, capture: true }))
    await page.mouse.move(p0.x, p0.y)
    await page.mouse.down()
    // The moves of one stretch of the drag arrive together, as they do when the page is busy and has no time to redraw
    // between them: the stroke must still end up with the whole path.
    await page.evaluate((moves) => {
      const target = document.querySelector('.pb-draw-capture') as HTMLElement
      const pointerId = (window as any).__pid as number
      for (const m of moves) {
        target.dispatchEvent(new PointerEvent('pointermove', { pointerId, pointerType: 'mouse', isPrimary: true, buttons: 1, clientX: m.x, clientY: m.y, bubbles: true, cancelable: true }))
      }
    }, path)
    const last = path[path.length - 1]
    await page.mouse.move(last.x, last.y)
    await page.mouse.up()
    const st = (await strokes(page)).filter((s: any) => s.kind === name)
    expect(st, name).toHaveLength(1)
    // First point (stored twice at the press) plus the 24 moves.
    expect(st[0].points.length, `${name} points`).toBeGreaterThanOrEqual(24)
    // The last point is where the drag ended.
    const end = st[0].points[st[0].points.length - 1]
    const endScreen = await screen(page, end[0], end[1])
    expect(Math.hypot(endScreen.x - last.x, endScreen.y - last.y)).toBeLessThan(1.5)
  }
  await app.close()
})

test('a pen stroke the browser cancels is dropped, and the next stroke starts clean', async () => {
  const { app, page } = await launch()
  await createWorkspace(page, workspaceDir(), 'Pen cancel')
  await tool(page, 'pen')
  const a = await screen(page, 100, 100)
  await page.evaluate(() => window.addEventListener('pointerdown', (e) => ((window as any).__pid = e.pointerId), { once: true, capture: true }))
  await page.mouse.move(a.x, a.y)
  await page.mouse.down()
  const mid = await screen(page, 160, 140)
  await page.mouse.move(mid.x, mid.y, { steps: 4 })
  // The browser takes the pointer away (a palm touch, a pen leaving range): the half stroke is not kept.
  await page.evaluate(() => {
    const target = document.querySelector('.pb-draw-capture') as HTMLElement
    target.dispatchEvent(new PointerEvent('pointercancel', { pointerId: (window as any).__pid, pointerType: 'mouse', isPrimary: true, bubbles: true, cancelable: true }))
  })
  await page.mouse.up()
  expect(await strokes(page)).toHaveLength(0)
  expect(await page.locator('.pb-strokes path').count()).toBe(0)
  // The next stroke has only its own points.
  await drag(page, [400, 300], [520, 380])
  const st = await strokes(page)
  expect(st).toHaveLength(1)
  expect(st[0].points.every((p: number[]) => p[0] >= 395 && p[1] >= 295)).toBe(true)
  await app.close()
})
