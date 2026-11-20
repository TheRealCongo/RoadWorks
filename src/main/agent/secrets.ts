import { app, safeStorage } from 'electron'
import { promises as fsp } from 'fs'
import { join } from 'path'
import { writeAtomic } from '../workspace/fsAtomic'

/**
 * Small secrets (endpoint API keys, hub member keys) encrypted with the OS keychain via safeStorage
 * (DPAPI on Windows) in userData/secrets.json. Never written to a workspace folder.
 */
function file(): string {
  return join(app.getPath('userData'), 'secrets.json')
}

async function readAll(): Promise<Record<string, string>> {
  try {
    const j = JSON.parse(await fsp.readFile(file(), 'utf8'))
    return typeof j === 'object' && j ? j : {}
  } catch {
    return {}
  }
}

export async function setSecret(name: string, value: string | null): Promise<void> {
  const all = await readAll()
  if (!value) delete all[name]
  else if (safeStorage.isEncryptionAvailable()) all[name] = 'enc:' + safeStorage.encryptString(value).toString('base64')
  // Without an OS keychain (some Linux setups) keep it obfuscated rather than refuse.
  else all[name] = 'b64:' + Buffer.from(value, 'utf8').toString('base64')
  await writeAtomic(file(), JSON.stringify(all, null, 2))
}

export async function getSecret(name: string): Promise<string | null> {
  const v = (await readAll())[name]
  if (!v) return null
  try {
    if (v.startsWith('enc:')) return safeStorage.decryptString(Buffer.from(v.slice(4), 'base64'))
    if (v.startsWith('b64:')) return Buffer.from(v.slice(4), 'base64').toString('utf8')
  } catch {
    return null
  }
  return null
}

export async function hasSecret(name: string): Promise<boolean> {
  return !!(await readAll())[name]
}
