/**
 * Copies the bundled Iconify icon sets into resources/icons/<set>.json for shipping.
 * The `info` block (name, total, license, author) is merged in from each package's info.json,
 * so main can list sets and render attribution without reading node_modules at runtime.
 *
 * Idempotent: re-running produces the same files. Run from the repo root:
 *   node scripts/copy-icons.mjs
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const SETS = ['lucide', 'tabler', 'mdi', 'pixelarticons', 'game-icons', 'fluent-emoji-flat']

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const outDir = join(root, 'resources', 'icons')
mkdirSync(outDir, { recursive: true })

for (const set of SETS) {
  const pkgDir = join(root, 'node_modules', '@iconify-json', set)
  const icons = JSON.parse(readFileSync(join(pkgDir, 'icons.json'), 'utf8'))
  let info = null
  try {
    info = JSON.parse(readFileSync(join(pkgDir, 'info.json'), 'utf8'))
  } catch {
    // no info.json — keep the set as-is
  }
  const out = { ...icons }
  if (info) out.info = info
  const dest = join(outDir, `${set}.json`)
  const text = JSON.stringify(out)
  writeFileSync(dest, text, 'utf8')
  console.log(`copied ${set} (${Object.keys(icons.icons ?? {}).length} icons) -> resources/icons/${set}.json`)
}
