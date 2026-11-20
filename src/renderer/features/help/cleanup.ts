import { getNodeDef } from '../../nodes/registry'
import { useWorkspace } from '../../store/workspace'
import { confirmDialog } from '../../ui/dialogs'
import { notify } from '../../store/notices'

const HEX = /^[0-9a-f]{64}$/

/** Every asset id any node references (declared refs plus any 64-hex string in node data). */
export function referencedAssets(): Set<string> {
  const out = new Set<string>()
  const scan = (v: unknown): void => {
    if (typeof v === 'string') {
      if (HEX.test(v)) out.add(v)
    } else if (Array.isArray(v)) v.forEach(scan)
    else if (v && typeof v === 'object') Object.values(v).forEach(scan)
  }
  for (const b of Object.values(useWorkspace.getState().boards)) {
    for (const n of b.nodes) {
      const def = getNodeDef(n.type)
      try {
        def?.assetRefs?.(n.data).forEach((id) => out.add(id))
      } catch {
        /* ignore */
      }
      scan(n.data)
    }
  }
  return out
}

export async function cleanUnusedAssets(): Promise<void> {
  const unused = await window.pb.asset.unused([...referencedAssets()])
  if (unused.length === 0) return void notify('ok', 'No unused files. Every file in the workspace is on a board.')
  const ok = await confirmDialog(`Move ${unused.length} unused file${unused.length === 1 ? '' : 's'} to the Recycle Bin?`, {
    body: 'These files are in the workspace folder but no board uses them any more (for example, images you deleted). Snapshots older than the deletion may still point at them.',
    okLabel: 'Move to Recycle Bin'
  })
  if (!ok) return
  await window.pb.asset.trash(unused)
  notify('ok', `Moved ${unused.length} file${unused.length === 1 ? '' : 's'} to the Recycle Bin.`)
}
