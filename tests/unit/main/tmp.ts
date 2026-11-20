import { mkdtempSync, mkdirSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'

/** Temp workspace root with spaces and non-ASCII characters (Review Focus 2). */
export function tmpRoot(): string {
  const base = mkdtempSync(join(tmpdir(), 'pb-test-'))
  const root = join(base, 'My Boards', 'Документы')
  mkdirSync(root, { recursive: true })
  return root
}
