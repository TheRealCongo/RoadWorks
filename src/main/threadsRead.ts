import { app } from 'electron'
import { promises as fsp } from 'fs'
import { join } from 'path'
import { writeAtomic } from './workspace/fsAtomic'

/**
 * Per-client read times for threads, stored in `userData/threads-read.json` and debounced
 * so a burst of opens is one atomic write. Writes are flushed before the app quits.
 */
let cache: Record<string, string> | null = null
let pending = false
let timer: ReturnType<typeof setTimeout> | null = null

function file(): string {
  return join(app.getPath('userData'), 'threads-read.json')
}

export async function getThreadsRead(): Promise<Record<string, string>> {
  if (cache) return { ...cache }
  try {
    const raw = JSON.parse(await fsp.readFile(file(), 'utf8'))
    cache = typeof raw === 'object' && raw !== null && !Array.isArray(raw) ? raw : {}
  } catch {
    cache = {}
  }
  return { ...cache }
}

export async function setThreadsRead(threadId: string, iso: string): Promise<void> {
  await getThreadsRead()
  cache![threadId] = iso
  pending = true
  if (timer) clearTimeout(timer)
  timer = setTimeout(() => void flushThreadsRead(), 400)
}

/** Writes any pending read times now (used before quit so nothing is lost). */
export async function flushThreadsRead(): Promise<void> {
  if (timer) {
    clearTimeout(timer)
    timer = null
  }
  if (!cache || !pending) return
  pending = false
  const snapshot = JSON.stringify(cache, null, 2)
  await writeAtomic(file(), snapshot).catch(() => {})
}
