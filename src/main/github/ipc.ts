import { ipcMain } from 'electron'
import { loadSettings } from '../settings'
import { state } from '../state'
import { activity, cancelSignIn, githubState, signOut, startSignIn } from './github'

const fold = (p: string): string => (process.platform === 'win32' ? p.toLowerCase() : p)

/** A project's repo and (only if the user chose it in RoadWorks) its folder on this PC. */
async function projectSource(projectId: string): Promise<{ repo?: string; folder?: string }> {
  const p = state.roadmap?.current.doc.projects[projectId]
  if (!p) throw new Error("That project doesn't exist.")
  const trusted = (await loadSettings()).roadmapFolders ?? []
  const folder = p.folder && trusted.some((f) => fold(f) === fold(p.folder!)) ? p.folder : undefined
  return { repo: p.repo || undefined, folder }
}

/** For the agent tool: what happened in a local project's repo (or clone) since a date. */
export async function projectActivity(projectId: string, since?: string): Promise<ReturnType<typeof activity>> {
  return activity({ ...(await projectSource(projectId)), since })
}

export function registerGithubIpc(): void {
  ipcMain.handle('pb:github.state', () => githubState())
  ipcMain.handle('pb:github.signIn', () => startSignIn())
  ipcMain.handle('pb:github.cancel', () => cancelSignIn())
  ipcMain.handle('pb:github.signOut', () => signOut())
  /** One of this workspace's projects: its repo, or its clone on this PC. */
  ipcMain.handle('pb:github.activity', (_e, target: { project: string }, since?: string) => projectActivity(String(target?.project ?? ''), since))
}
