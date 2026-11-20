import { app, ipcMain, net } from 'electron'
import { promises as fsp } from 'fs'
import { join } from 'path'
import { cleanKit, emptyKit, isDiscordWebhook, patchKit, type Kit } from '../../shared/distribution'
import { getSecret, setSecret } from '../agent/secrets'
import { writeAtomic } from '../workspace/fsAtomic'
import { state } from '../state'

/**
 * Distribution kits live in the workspace, one file per roadmap project (distribution/<project>.json), so
 * they travel with the workspace like boards do. Writes for one project queue, so a window edit and an
 * agent edit landing together both count.
 */
const now = (): string => new Date().toISOString()
const ID = /^[A-Za-z0-9_.~:@+-]{1,80}$/

function dir(): string {
  if (!state.store) throw new Error('Open a workspace first.')
  return join(state.store.root, 'distribution')
}

function file(project: string): string {
  if (!ID.test(project)) throw new Error("That project id isn't valid.")
  return join(dir(), `${project.replace(/[^A-Za-z0-9_.-]/g, '_')}.json`)
}

export async function readKit(project: string): Promise<Kit> {
  try {
    return cleanKit(JSON.parse(await fsp.readFile(file(project), 'utf8')), project, now())
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return emptyKit(project, now())
    throw new Error(`The kit file for ${project} can't be read: ${(e as Error).message}`)
  }
}

const queues = new Map<string, Promise<unknown>>()

/** Changes part of a kit (whole sections or single fields) and saves it. Answers the kit as saved. */
export function changeKit(project: string, patch: Record<string, unknown>): Promise<Kit> {
  const job = (queues.get(project) ?? Promise.resolve()).then(async () => {
    const next = patchKit(await readKit(project), patch, now())
    if (JSON.stringify(next).length > 1_000_000) throw new Error('This kit is too large. Remove some media or text.')
    await fsp.mkdir(dir(), { recursive: true })
    await writeAtomic(file(project), JSON.stringify(next, null, 1))
    const w = state.win
    if (w && !w.isDestroyed()) w.webContents.send('pb:dist.changed', next)
    return next
  })
  queues.set(project, job.catch(() => undefined))
  return job
}

const webhookKey = (project: string): string => `discord.webhook.${project}`

/**
 * Posts the kit's Discord message through the project's webhook, with its pictures attached. Only ever
 * called from the window's Post button (agents have no tool for it).
 */
async function postDiscord(project: string, payload: Record<string, unknown>, files: { name: string; bytes: Uint8Array }[]): Promise<{ ok: true; id: string }> {
  const url = await getSecret(webhookKey(project))
  if (!url || !isDiscordWebhook(url)) throw new Error('Add a Discord webhook for this project first.')
  if (files.length > 10) throw new Error('Discord takes at most 10 files per post.')
  const total = files.reduce((n, f) => n + f.bytes.byteLength, 0)
  if (total > 24 * 1024 * 1024) throw new Error('The pictures add up to more than Discord takes in one post (25 MB). Use fewer or smaller ones.')
  const form = new FormData()
  form.append('payload_json', JSON.stringify(payload))
  files.forEach((f, i) => form.append(`files[${i}]`, new Blob([new Uint8Array(f.bytes)]), f.name.replace(/[^A-Za-z0-9_.-]/g, '_')))
  const res = await net.fetch(`${url}?wait=true`, { method: 'POST', body: form, headers: { 'User-Agent': `RoadWorks/${app.getVersion()}` } })
  const j = (await res.json().catch(() => null)) as { id?: string; message?: string } | null
  if (!res.ok) throw new Error(`Discord refused the post: ${j?.message ?? res.status}`)
  return { ok: true, id: j?.id ?? '' }
}

export function registerDistributionIpc(): void {
  ipcMain.handle('pb:dist.get', (_e, project: string) => readKit(project))
  ipcMain.handle('pb:dist.change', (_e, project: string, patch: Record<string, unknown>) => changeKit(project, patch))
  ipcMain.handle('pb:dist.hasWebhook', async (_e, project: string) => !!(await getSecret(webhookKey(project))))
  ipcMain.handle('pb:dist.setWebhook', async (_e, project: string, url: string | null) => {
    if (url && !isDiscordWebhook(url)) throw new Error("That isn't a Discord webhook address (https://discord.com/api/webhooks/…).")
    await setSecret(webhookKey(project), url ? url.trim() : null)
  })
  ipcMain.handle('pb:dist.postDiscord', (_e, project: string, payload: Record<string, unknown>, files: { name: string; bytes: Uint8Array }[]) => postDiscord(project, payload, files))
}
