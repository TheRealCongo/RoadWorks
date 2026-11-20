import { useWorkspace } from '../../store/workspace'
import { notify } from '../../store/notices'
import { promptText } from '../../ui/dialogs'
import { addNodeOfType } from '../../canvas/actions'
import { PACKAGE_EXT } from '@shared/packageFile'

function cleanError(e: unknown): string {
  return String((e as Error)?.message ?? e).replace(/^Error invoking remote method '[^']+': (\w*Error: )?/, '')
}

/** Imports a board package (.roadworks or .planboard) as a new board inside the current board and opens it. */
export async function importPackageFile(path: string, opts: { asTemplate: boolean }): Promise<void> {
  const s = useWorkspace.getState()
  const parent = s.currentBoardId ?? s.meta?.rootBoardId
  if (!parent) return
  try {
    const res = await window.pb.pkg.import(path)
    const boards = res.boards.map((b) => (b.id === res.rootBoardId ? { ...b, parentBoardId: parent } : b))
    s.addBoards(boards)
    s.setMeta((m) => {
      m.boardOrder[parent] = [...(m.boardOrder[parent] ?? []), res.rootBoardId]
    })
    s.navigate(parent)
    addNodeOfType('board', undefined, { boardId: res.rootBoardId })
    s.navigate(res.rootBoardId)
    notify('ok', opts.asTemplate ? `Created “${boards.find((b) => b.id === res.rootBoardId)?.title}” from the template.` : `Imported “${boards.find((b) => b.id === res.rootBoardId)?.title}”.`)
  } catch (e) {
    notify('error', `Could not import: ${cleanError(e)}`)
  }
}

export async function saveBoardAsTemplate(): Promise<void> {
  const s = useWorkspace.getState()
  const id = s.currentBoardId
  if (!id) return
  const title = await promptText('Save as template', { value: s.boards[id].title, label: 'Template name', okLabel: 'Next' })
  if (!title?.trim()) return
  const description = (await promptText('Describe the template', { label: 'Shown in the template gallery', placeholder: 'What is it for?', okLabel: 'Save template' })) ?? ''
  try {
    await s.flushSaves()
    await window.pb.pkg.saveTemplate(id, Object.values(useWorkspace.getState().boards), title.trim(), description.trim())
    notify('ok', `Saved “${title.trim()}” to your templates.`)
  } catch (e) {
    notify('error', `Could not save the template: ${cleanError(e)}`)
  }
}

export async function exportBoardPackage(): Promise<void> {
  const s = useWorkspace.getState()
  const id = s.currentBoardId
  if (!id) return
  const title = s.boards[id].title
  const path = await window.pb.app.saveDialog(`${title.replace(/[<>:"/\\|?*]+/g, '').trim() || 'board'}${PACKAGE_EXT}`, [{ name: 'RoadWorks package', extensions: ['roadworks'] }])
  if (!path) return
  try {
    await s.flushSaves()
    await window.pb.pkg.exportBoard(id, path, Object.values(useWorkspace.getState().boards), title)
    notify('ok', `Saved “${title}” as a package. Double-click it to import it into RoadWorks.`, { label: 'Show file', run: () => void window.pb.app.showItemInFolder(path) })
  } catch (e) {
    notify('error', `Could not export: ${cleanError(e)}`)
  }
}
