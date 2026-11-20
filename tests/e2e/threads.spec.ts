import { test, expect } from '@playwright/test'
import { readFileSync } from 'fs'
import { join } from 'path'
import { launch, createWorkspace, workspaceDir, boardJson, closeLikeUser } from './helpers'

test('comment on a note, reply, resolve, survive deletion, remote mention, persist', async () => {
  const ws = workspaceDir()
  let { app, page, userData } = await launch()
  await page.addInitScript(() => {
    ;(window as any).__notes = []
    ;(window as any).Notification = class {
      onclick: (() => void) | null = null
      constructor(title: string, opts: { body?: string }) { (window as any).__notes.push({ title, body: opts?.body }) }
    }
  })
  await page.reload()
  await createWorkspace(page, ws, 'Threads')
  await page.evaluate(() => (window as any).__planboard.settings.getState().set({ profile: { clientId: 'me-1', name: 'Planner', color: '#f2c14e' } }))

  // A note to comment on.
  await page.evaluate(() => {
    const s = (window as any).__planboard.workspace.getState()
    s.change(s.currentBoardId, (b: any) => { b.nodes.push({ id: 'n1', type: 'sticky', x: 300, y: 200, w: 220, h: 180, z: 1, dataVersion: 1, data: { text: 'Grid ref', colorIdx: 1 } }) })
  })
  const note = page.locator('.react-flow__node[data-id="n1"]')
  await expect(note).toBeVisible()

  // 1. C, click the note, type, Ctrl+Enter.
  await page.locator('.react-flow__pane').click({ position: { x: 900, y: 300 } })
  await page.keyboard.press('c')
  const box = (await note.boundingBox())!
  await page.mouse.click(box.x + 40, box.y + 30)
  const composer = page.locator('.pb-thread-pop textarea')
  await expect(composer).toBeFocused()
  await composer.type('Check grid ref @Plan')
  await expect(page.locator('.pb-thread-mentions')).toContainText('Planner')
  await page.keyboard.press('Enter')
  await composer.type('please')
  await page.keyboard.press('Control+Enter')
  let b = await boardJson(page)
  expect(b.threads).toHaveLength(1)
  expect(b.threads[0].anchor.nodeId).toBe('n1')
  expect(b.threads[0].comments[0].text).toBe('Check grid ref @Planner please')
  expect(b.threads[0].comments[0].mentions).toEqual(['me-1'])
  const pin = page.locator('.pb-thread-pin')
  await expect(pin).toHaveCount(1)

  // 2. The pin follows the note.
  const before = (await pin.boundingBox())!
  await page.evaluate(() => {
    const s = (window as any).__planboard.workspace.getState()
    s.change(s.currentBoardId, (b: any) => { b.nodes[0].x += 200 })
  })
  await expect.poll(async () => Math.round(((await pin.boundingBox())!.x - before.x) / 10)).toBeGreaterThan(5)

  // 3. Reply, resolve: the pin hides; "Show resolved pins" brings it back.
  const reply = page.locator('.pb-thread-pop .pb-thread-composer textarea').last()
  await reply.click()
  await reply.type('done')
  await page.keyboard.press('Control+Enter')
  await expect(page.locator('.pb-thread-comment')).toHaveCount(2)
  await page.locator('.pb-thread-pop button[title="Resolve"]').click()
  await expect(pin).toHaveCount(0)
  await page.keyboard.press('Control+Shift+M')
  await expect(page.locator('.pb-sidepanel[data-panel="threads"]')).toBeVisible()
  await page.getByLabel('Show resolved pins').check()
  await expect(pin).toHaveCount(1)

  // 4. Delete the note: the thread stays, anchored to the board.
  await page.keyboard.press('Escape')
  await page.locator('.react-flow__pane').click({ position: { x: 150, y: 700 } })
  await page.evaluate(() => (window as any).__planboard.workspace.getState().setSelection(['n1']))
  await page.keyboard.press('Delete')
  b = await boardJson(page)
  expect(b.nodes.find((n: any) => n.id === 'n1')).toBeUndefined()
  expect(b.threads).toHaveLength(1)
  expect(b.threads[0].anchor.nodeId).toBeUndefined()

  // 5. A comment by someone else that mentions me (as on an imported board) shows as unread.
  await page.evaluate(() => {
    const s = (window as any).__planboard.workspace.getState()
    const t = { id: 'tr', anchor: { x: 50, y: 50 }, resolved: false, createdAt: new Date().toISOString(), comments: [{ id: 'cr', author: { id: 'mate', name: 'Rook', color: '#4ea3f2', kind: 'person' }, text: 'Can you check this @Planner', mentions: ['me-1'], createdAt: new Date().toISOString() }] }
    s.change(s.currentBoardId, (d: any) => { d.threads.push(t) })
  })
  await page.locator('.pb-threads-filters [data-filter="mentions"]').click()
  await expect(page.locator('.pb-threads-filters [data-filter="mentions"] .count')).toHaveText('2')
  await expect(page.locator('.pb-threads-row.unread')).toHaveCount(1)
  await page.locator('.pb-threads-row.unread').click()
  await expect(page.locator('.pb-thread-pop')).toContainText('Can you check this')
  await expect(page.locator('.pb-threads-row.unread')).toHaveCount(0)

  await closeLikeUser(app)
  const read = JSON.parse(readFileSync(join(userData, 'threads-read.json'), 'utf8'))
  expect(Object.keys(read)).toEqual(expect.arrayContaining(['tr']))

  ;({ app, page } = await launch(userData))
  await page.waitForSelector('.pb-canvas .react-flow')
  b = await boardJson(page)
  expect(b.threads.map((t: any) => t.id)).toContain('tr')
  expect(b.threads).toHaveLength(2)
  await app.close()
})
