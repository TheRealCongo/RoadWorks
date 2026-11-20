import { test, expect } from '@playwright/test'
import { existsSync, readFileSync } from 'fs'
import { randomBytes } from 'crypto'
import { join } from 'path'
import { launch } from './helpers'

test('secrets are stored with Windows protection (DPAPI) and never as plain text', async () => {
  test.skip(process.platform !== 'win32', 'DPAPI is a Windows feature')
  const { app, page, userData } = await launch()
  expect(await app.evaluate(({ safeStorage }) => safeStorage.isEncryptionAvailable())).toBe(true)

  // A secret saved the way Settings saves an endpoint key goes to secrets.json in the profile.
  const secret = 'pb-test-' + randomBytes(12).toString('hex')
  await page.evaluate((k) => (window as any).pb.agent.setEndpointKey(k), secret)
  expect(await page.evaluate(() => (window as any).pb.agent.hasEndpointKey())).toBe(true)
  const file = join(userData, 'secrets.json')
  const raw = readFileSync(file, 'utf8')
  expect(raw).not.toContain(secret)
  const stored: string = JSON.parse(raw)['agent.endpoint']
  expect(stored.startsWith('enc:')).toBe(true)
  const blob = Buffer.from(stored.slice(4), 'base64')
  expect(blob.includes(Buffer.from(secret))).toBe(false)
  expect(blob.subarray(0, 3).toString('latin1')).toBe('v10') // Chromium's os_crypt envelope: AES-GCM under the profile key

  // The product reads it back (decrypted in the app, only a yes/no comes out), and removing it leaves nothing behind.
  expect(await app.evaluate(({ safeStorage }, [b64, expected]) => safeStorage.decryptString(Buffer.from(b64, 'base64')) === expected, [stored.slice(4), secret])).toBe(true)
  await page.evaluate(() => (window as any).pb.agent.setEndpointKey(null))
  expect(await page.evaluate(() => (window as any).pb.agent.hasEndpointKey())).toBe(false)
  expect(readFileSync(file, 'utf8')).not.toContain('agent.endpoint')
  await app.close()

  // The profile key is itself wrapped by DPAPI (the user's Windows login): "DPAPI" + a DPAPI blob. Chromium writes
  // Local State in the background and when the app quits, so it is read after the quit.
  const localState = join(userData, 'Local State')
  expect(existsSync(localState)).toBe(true)
  const key = Buffer.from(JSON.parse(readFileSync(localState, 'utf8')).os_crypt.encrypted_key, 'base64')
  expect(key.subarray(0, 5).toString('latin1')).toBe('DPAPI')
  expect(key.subarray(5, 9).toString('hex')).toBe('01000000') // DPAPI blob version
  expect(key.subarray(9, 25).toString('hex')).toBe('d08c9ddf0115d1118c7a00c04fc297eb') // the DPAPI provider id
  expect(key.length).toBeGreaterThan(100)
})
