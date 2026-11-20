import type { Stroke } from '@shared/model'
import { useWorkspace } from '../../store/workspace'
import { notify } from '../../store/notices'
import { assetUrl } from '../../nodes/media/assets'
import { shapeGeometry, strokePivot } from '../draw/shapes'
import { boundsOfStrokes } from '../draw/strokeActions'

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;')

/** The given strokes as a standalone SVG document, cropped to their bounds. */
export function strokesToSvg(strokes: Stroke[], pad = 8): string {
  const b = boundsOfStrokes(strokes.filter((s) => s.kind !== 'stamp'))
  if (!b) return ''
  const parts: string[] = []
  for (const s of strokes) {
    if (s.kind === 'stamp') continue
    const op = s.kind === 'highlighter' ? Math.min(s.opacity, 0.38) : s.opacity
    const pv = s.rotation ? strokePivot(s) : null
    const tr = pv ? ` transform="rotate(${((s.rotation! * 180) / Math.PI).toFixed(2)} ${pv.x} ${pv.y})"` : ''
    if (s.kind === 'text') {
      const [x, y] = s.points[0]
      parts.push(`<text x="${x}" y="${y}" fill="${esc(s.color)}" opacity="${op}" font-size="${s.fontSize ?? 20}" font-family="Barlow, sans-serif" font-weight="600" dominant-baseline="hanging"${tr}>${esc(s.text ?? '')}</text>`)
      continue
    }
    const g = shapeGeometry(s)
    if (s.kind === 'pen' || s.kind === 'highlighter') {
      parts.push(`<path d="${g.d}" fill="${esc(s.color)}" opacity="${op}"/>`)
      continue
    }
    const dash = s.dash === 'dashed' ? ` stroke-dasharray="${s.size * 3} ${s.size * 2}"` : s.dash === 'dotted' ? ` stroke-dasharray="0.1 ${s.size * 2}"` : ''
    parts.push(
      `<g opacity="${op}" stroke="${esc(s.color)}" stroke-width="${s.size}" stroke-linecap="round" stroke-linejoin="round"${tr}>` +
        `<path d="${g.d}" fill="${g.closed && s.fill ? esc(s.fill) : 'none'}"${dash}/>` +
        g.arrowHeads.map((h) => `<path d="${h}" fill="${esc(s.color)}"/>`).join('') +
        '</g>'
    )
  }
  const x = b.x - pad
  const y = b.y - pad
  const w = b.w + pad * 2
  const h = b.h + pad * 2
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x} ${y} ${w} ${h}" width="${Math.round(w)}" height="${Math.round(h)}">${parts.join('')}</svg>`
}

/** Saves the selected icon/graphic/image nodes, or the selected strokes, to My library. Returns how many. */
export async function saveSelectionToLibrary(): Promise<number> {
  const s = useWorkspace.getState()
  const b = s.currentBoardId ? s.boards[s.currentBoardId] : null
  if (!b) return 0
  let n = 0
  const save = async (name: string, bytes: Uint8Array): Promise<void> => {
    await window.pb.library.importBytes(name, bytes, 'mine', 'Saved')
    n++
  }
  const strokes = b.strokes.filter((x) => s.strokeSelection.includes(x.id))
  if (strokes.length) await save('Drawing.svg', new TextEncoder().encode(strokesToSvg(strokes)))
  for (const node of b.nodes.filter((x) => s.selection.includes(x.id))) {
    const d = node.data as Record<string, any>
    try {
      if (node.type === 'graphic' && d.svg) await save(`${d.title || 'Graphic'}.svg`, new TextEncoder().encode(d.svg))
      else if (node.type === 'icon' && d.ref?.kind === 'icon') {
        const svg = await window.pb.library.iconSvg(d.ref.set, d.ref.name, d.color)
        if (svg) await save(`${d.label || d.ref.name}.svg`, new TextEncoder().encode(svg))
      } else if ((node.type === 'icon' && d.ref?.kind === 'asset') || (node.type === 'image' && d.asset)) {
        const asset = node.type === 'icon' ? d.ref.asset : d.asset
        const bytes = new Uint8Array(await (await fetch(assetUrl(asset))).arrayBuffer())
        await save(asset.name || `Image.${asset.ext}`, bytes)
      }
    } catch (e) {
      notify('error', `Could not save one item: ${(e as Error).message}`)
    }
  }
  notify(n ? 'ok' : 'warn', n ? `Saved ${n} item${n === 1 ? '' : 's'} to your library.` : 'Select icons, graphics, images or drawn strokes first.')
  return n
}
