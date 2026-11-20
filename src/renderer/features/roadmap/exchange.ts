/** Roadmap export and import from the window: main shows the dialogs and writes or reads the file. */
import { notify } from '../../store/notices'
import { useRoadmap } from './store'

const clean = (e: unknown): string => String((e as Error)?.message ?? e).replace(/^Error invoking remote method '[^']+': (\w*Error: )?/, '')
const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`

function saved(path: string, what: string): void {
  notify('ok', `Saved ${what}.`, { label: 'Show file', run: () => void window.pb.app.showItemInFolder(path) })
}

/** "Export roadmap…" (no project) or "Export project…": a .roadmap.json another RoadWorks can import. */
export async function exportRoadmapFile(projectId?: string): Promise<void> {
  try {
    const path = await window.pb.roadmap.exportFile(projectId ?? null)
    if (path) saved(path, projectId ? 'the project' : 'the roadmap')
  } catch (e) {
    notify('error', `Could not export: ${clean(e)}`)
  }
}

/** "Export roadmap as Markdown…": folders, projects, phases and cards for reading. */
export async function exportRoadmapMarkdown(): Promise<void> {
  try {
    const path = await window.pb.roadmap.exportMarkdown()
    if (path) saved(path, 'the roadmap as Markdown')
  } catch (e) {
    notify('error', `Could not export: ${clean(e)}`)
  }
}

/** "Import roadmap…": adds a .roadmap.json next to what is there and opens the first imported project. */
export async function importRoadmapFile(): Promise<void> {
  try {
    const r = await window.pb.roadmap.importExport()
    if (!r) return
    const a = r.added
    notify('ok', `Imported ${plural(a.projects, 'project')}, ${plural(a.phases, 'phase')} and ${plural(a.cards, 'card')}${a.folders ? ` in ${plural(a.folders, 'new folder')}` : ''}.`)
    if (r.projects[0]) useRoadmap.getState().select({ kind: 'local', id: r.projects[0] })
  } catch (e) {
    notify('error', `Could not import: ${clean(e)}`)
  }
}
