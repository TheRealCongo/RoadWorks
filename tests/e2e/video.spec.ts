import { test, expect, Page } from '@playwright/test'
import { launch, createWorkspace, workspaceDir, boardJson, closeLikeUser } from './helpers'

/** Pastes text on the canvas the way Ctrl+V does (a real paste event). */
async function pasteText(page: Page, text: string): Promise<void> {
  await page.locator('.react-flow__pane').click({ position: { x: 640, y: 420 } })
  await page.evaluate((t) => {
    const dt = new DataTransfer()
    dt.setData('text/plain', t)
    window.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }))
  }, text)
}

const nodesOf = async (page: Page, type: string) => (await boardJson(page)).nodes.filter((n: any) => n.type === type)

test('YouTube and direct video links: metadata, playback, bookmarks, persistence', async () => {
  test.setTimeout(150_000)
  const ws = workspaceDir()
  let { app, page, userData } = await launch()
  await createWorkspace(page, ws, 'Video')

  // 1. A YouTube URL with a start time becomes a video link.
  await pasteText(page, 'https://www.youtube.com/watch?v=jNQXAC9IVRw&t=5s')
  await expect.poll(async () => (await nodesOf(page, 'videolink')).length).toBe(1)
  let [yt] = await nodesOf(page, 'videolink')
  expect(yt.data).toMatchObject({ provider: 'youtube', videoId: 'jNQXAC9IVRw', start: 5 })

  // 2. Title, channel and a local thumbnail arrive from oEmbed.
  await expect.poll(async () => (await nodesOf(page, 'videolink'))[0].data.fetchedAt, { timeout: 25_000 }).toBeTruthy()
  ;[yt] = await nodesOf(page, 'videolink')
  test.info().annotations.push({ type: 'oembed', description: JSON.stringify({ title: yt.data.title, thumb: !!yt.data.thumb }) })
  expect(yt.data.title).toBeTruthy()
  expect(yt.data.thumb?.id).toMatch(/^[0-9a-f]{64}$/)

  // 3. Play in place: the nocookie embed loads without YouTube's "Error 153" (missing referrer).
  const card = page.locator(`.react-flow__node[data-id="${yt.id}"]`)
  await card.locator('.pb-vlink-play').click()
  const iframe = card.locator('iframe.pb-vlink-player')
  await expect(iframe).toHaveAttribute('src', /youtube-nocookie\.com\/embed\/jNQXAC9IVRw\?.*start=5/)
  const frame = await expect.poll(() => page.frames().find((f) => f.url().includes('youtube-nocookie.com/embed/jNQXAC9IVRw')), { timeout: 20_000 }).toBeTruthy().then(() => page.frames().find((f) => f.url().includes('youtube-nocookie.com/embed/jNQXAC9IVRw'))!)
  await frame.waitForLoadState('domcontentloaded')
  await page.waitForTimeout(4000)
  const body = (await frame.locator('body').innerText().catch(() => '')) || ''
  test.info().annotations.push({ type: 'player', description: body.slice(0, 200).replace(/\s+/g, ' ') })
  expect(body).not.toMatch(/Error 153|configuration error/i)
  const hasVideo = await frame.locator('video').count()
  test.info().annotations.push({ type: 'player-video-element', description: String(hasVideo) })

  // 4. A normal web address still makes a link card.
  await pasteText(page, 'https://example.com/')
  await expect.poll(async () => (await nodesOf(page, 'link')).length).toBe(1)

  // 5. A direct video file: plays in a <video>, and bookmarks work.
  await pasteText(page, 'https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4')
  await expect.poll(async () => (await nodesOf(page, 'videolink')).length).toBe(2)
  const direct = (await nodesOf(page, 'videolink')).find((n: any) => n.data.provider === 'direct')
  const dcard = page.locator(`.react-flow__node[data-id="${direct.id}"]`)
  await dcard.locator('.pb-vlink-play').click()
  const video = dcard.locator('video.pb-vlink-player')
  await expect(video).toBeVisible()
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.readyState), { timeout: 20_000 }).toBeGreaterThan(0)
  await video.evaluate((v: HTMLVideoElement) => { v.pause(); v.currentTime = 3 })
  await dcard.locator('.pb-bookmarks-head button').click()
  await expect.poll(async () => (await nodesOf(page, 'videolink')).find((n: any) => n.id === direct.id).data.bookmarks.length).toBe(1)
  const label = dcard.locator('.pb-bookmark-label')
  await label.fill('Bloom')
  await expect.poll(async () => (await nodesOf(page, 'videolink')).find((n: any) => n.id === direct.id).data.bookmarks[0]).toMatchObject({ t: 3, label: 'Bloom' })
  // Jumping to a bookmark seeks the player.
  await video.evaluate((v: HTMLVideoElement) => { v.pause(); v.currentTime = 0 })
  await dcard.locator('.pb-bookmark-time').click()
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => Math.round(v.currentTime))).toBeGreaterThanOrEqual(3)

  // 6. Link card <-> video conversion.
  const link = (await nodesOf(page, 'link'))[0]
  await page.evaluate((id) => (window as any).__planboard.workspace.getState().setSelection([id]), link.id)
  await page.evaluate((id) => {
    const s = (window as any).__planboard.workspace.getState()
    s.change(s.currentBoardId, (b: any) => { b.nodes.find((n: any) => n.id === id).data.url = 'https://vimeo.com/76979871' })
  }, link.id)
  await page.locator(`.react-flow__node[data-id="${link.id}"] .pb-link-video`).click()
  await expect.poll(async () => (await boardJson(page)).nodes.find((n: any) => n.id === link.id).type).toBe('videolink')

  await closeLikeUser(app)
  ;({ app, page } = await launch(userData))
  await page.waitForSelector('.pb-canvas .react-flow')
  const after = await nodesOf(page, 'videolink')
  expect(after).toHaveLength(3)
  expect(after.find((n: any) => n.data.provider === 'direct').data.bookmarks[0].label).toBe('Bloom')
  await app.close()
})
