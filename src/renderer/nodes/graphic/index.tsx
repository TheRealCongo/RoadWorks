import { useMemo } from 'react'
import { PenTool, Download, BookmarkPlus } from 'lucide-react'
import { NODE_DEFAULTS } from '@shared/nodeDefaults'
import { registerNode } from '../registry'
import type { NodeViewProps } from '../types'
import { sanitizeSvg } from '../../features/library/sanitizeSvg'
import { notify } from '../../store/notices'
import './style.css'

interface GraphicData {
  svg: string
  title?: string
}

const safeName = (s: string): string => s.replace(/[<>:"/\\|?*\u0000-\u001f]+/g, '').trim().slice(0, 60) || 'graphic'

function GraphicView({ node, selected }: NodeViewProps<GraphicData>): JSX.Element {
  const d = node.data
  // Sanitised again on render: data can arrive from files, packages, agents or teammates.
  const html = useMemo(() => sanitizeSvg(d.svg), [d.svg])
  return (
    <div className="pb-graphic">
      {html ? <div className="pb-graphic-svg" dangerouslySetInnerHTML={{ __html: html }} /> : <div className="pb-graphic-empty">Nothing to show</div>}
      {selected && html && (
        <div className="pb-graphic-tools nodrag">
          <button
            className="pb-icon-btn"
            title="Export SVG…"
            onClick={async () => {
              const p = await window.pb.app.saveDialog(safeName(d.title ?? 'graphic') + '.svg', [{ name: 'SVG image', extensions: ['svg'] }])
              if (p) await window.pb.file.writeText(p, html)
            }}
          >
            <Download size={14} />
          </button>
          <button
            className="pb-icon-btn"
            title="Save to library"
            onClick={async () => {
              await window.pb.library.importBytes(safeName(d.title ?? 'graphic') + '.svg', new TextEncoder().encode(html), 'mine', 'Saved')
              notify('ok', 'Saved to your library.')
            }}
          >
            <BookmarkPlus size={14} />
          </button>
        </div>
      )}
    </div>
  )
}

registerNode<GraphicData>({
  type: 'graphic',
  label: 'Graphic',
  icon: PenTool,
  category: 'media',
  description: 'A vector graphic (SVG). Paste SVG text, or let an agent draw one.',
  defaultSize: { w: 320, h: 240 },
  minSize: { w: 24, h: 24 },
  dataVersion: 1,
  keepAspect: true,
  createData: NODE_DEFAULTS.graphic as () => GraphicData,
  Component: GraphicView,
  toText: (d) => d.title || 'Graphic',
  dropPriority: 30,
  fromDrop: (f) => {
    const t = (f.text ?? '').trim()
    if (!t || !/^(<\?xml[\s\S]*?)?<svg[\s>]/i.test(t)) return null
    const svg = sanitizeSvg(t)
    return svg ? { svg } : null
  }
})
