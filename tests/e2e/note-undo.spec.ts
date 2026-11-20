import { test, expect, type Page } from '@playwright/test'
import { launch, createWorkspace, workspaceDir, boardJson } from './helpers'

/** The note's text as the board stores it. */
async function storedText(page: Page): Promise<string> {
  const node = (await boardJson(page)).nodes.at(-1)
  const walk = (n: any): string => (n?.type === 'text' ? n.text : (n?.content ?? []).map(walk).join(''))
  return walk(node?.data?.doc)
}

test('undo after typing in a note shows the earlier text in the note itself, not only in the saved board', async () => {
  const { app, page } = await launch()
  await createWorkspace(page, workspaceDir())
  await page.getByRole('button', { name: 'Note (N)' }).click()
  const editor = page.locator('.pb-note .ProseMirror')
  await expect(editor).toBeVisible()
  await editor.click()
  await page.keyboard.type('alpha')
  await page.keyboard.press('Escape')
  await expect.poll(() => storedText(page)).toBe('alpha')

  // A second editing session, so the undo below has an earlier text to go back to (a double-click opens the note again).
  await page.locator('.pb-note').dblclick()
  await expect.poll(() => page.evaluate(() => !!(window as any).__planboard.workspace.getState().editingNodeId)).toBe(true)
  await page.keyboard.press('End')
  await page.keyboard.type(' beta')
  await page.keyboard.press('Escape')
  await expect.poll(() => storedText(page)).toBe('alpha beta')
  await page.keyboard.press('Escape')

  await page.keyboard.press('Control+z')
  await expect.poll(() => storedText(page)).toBe('alpha')
  await expect(editor).toHaveText('alpha')

  await page.keyboard.press('Control+y')
  await expect.poll(() => storedText(page)).toBe('alpha beta')
  await expect(editor).toHaveText('alpha beta')
  await app.close()
})
