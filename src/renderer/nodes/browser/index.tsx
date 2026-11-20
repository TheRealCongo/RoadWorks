import { useRef, useState } from 'react'
import { Globe, RotateCw, ExternalLink, Camera, PanelRight } from 'lucide-react'
import { registerNode } from '../registry'
import type { NodeViewProps } from '../types'
import { useWorkspace } from '../../store/workspace'
import { makeNode } from '../../canvas/actions'
import { notify } from '../../store/notices'
import { useBrowserPanel } from '../../features/browser/BrowserPanel'
import './style.css'

interface BrowserData {
  url: string
  title?: string
}

function normalizeUrl(v: string): string {
  const t = v.trim()
  if (!t) return ''
  if (/^https?:\/\//i.test(t)) return t
  if (/\s/.test(t) || !t.includes('.')) return 'https://duckduckgo.com/?q=' + encodeURIComponent(t)
  return 'https://' + t
}

function BrowserView({ node, update, selected, boardId }: NodeViewProps<BrowserData>): JSX.Element {
  const d = node.data
  const frame = useRef<HTMLIFrameElement>(null)
  const [key, setKey] = useState(0)
  const [draft, setDraft] = useState(d.url)
  const capture = async (): Promise<void> => {
    const el = frame.current
    if (!el) return
    const r = el.getBoundingClientRect()
    try {
      const bytes = await window.pb.app.capturePage({ x: r.left, y: r.top, width: r.width, height: r.height })
      let host = 'page'
      try {
        host = new URL(d.url).hostname
      } catch {
        /* keep default */
      }
      const asset = await window.pb.asset.importBytes(bytes, `${host} capture.png`)
      const img = makeNode('image', node.x + node.w + 40, node.y, { asset, caption: d.url, rotation: 0, strokes: [], fit: true })
      useWorkspace.getState().change(boardId, (b) => {
        img.z = Math.max(0, ...b.nodes.map((n) => n.z)) + 1
        if (node.parentId) img.parentId = node.parentId
        b.nodes.push(img)
      })
      notify('ok', 'Captured the page as an image next to it.')
    } catch (e) {
      notify('error', `Capture failed: ${(e as Error).message}`)
    }
  }
  return (
    <div className="pb-browser">
      <form
        className="pb-browser-bar nodrag"
        onSubmit={(e) => {
          e.preventDefault()
          const u = normalizeUrl(draft)
          setDraft(u)
          update((x) => { x.url = u })
        }}
      >
        <Globe size={14} />
        <input value={draft} placeholder="Type a web address or search" onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => e.stopPropagation()} />
        <button type="button" className="pb-icon-btn" title="Reload" onClick={() => setKey((k) => k + 1)}><RotateCw size={13} /></button>
        <button type="button" className="pb-icon-btn" title="Capture as image" onClick={() => void capture()} disabled={!d.url}><Camera size={13} /></button>
        <button type="button" className="pb-icon-btn" title="Open in the side browser (for sites that need a login)" onClick={() => d.url && useBrowserPanel.getState().show(d.url)} disabled={!d.url}><PanelRight size={13} /></button>
        <button type="button" className="pb-icon-btn" title="Open in your browser" onClick={() => d.url && void window.pb.app.openExternal(d.url)} disabled={!d.url}><ExternalLink size={13} /></button>
      </form>
      <div className="pb-browser-frame">
        {d.url ? (
          <>
            <iframe
              key={key}
              ref={frame}
              src={d.url}
              title={d.title ?? d.url}
              sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox"
              allow="fullscreen; clipboard-read; clipboard-write"
              referrerPolicy="strict-origin-when-cross-origin"
              className={selected ? 'nodrag nowheel' : ''}
            />
            {!selected && <div className="pb-browser-shield" title="Select the node to use the page" />}
          </>
        ) : (
          <div className="pb-browser-empty">
            <Globe size={26} />
            <p>Type an address above. Pages stay live on the board; select the node to scroll and click inside it.</p>
          </div>
        )}
      </div>
    </div>
  )
}

registerNode<BrowserData>({
  type: 'browser',
  label: 'Web page',
  icon: Globe,
  category: 'data',
  description: 'A live web page on the board, for wikis, docs and references.',
  defaultSize: { w: 640, h: 460 },
  minSize: { w: 260, h: 180 },
  dataVersion: 1,
  editable: false,
  createData: () => ({ url: '' }),
  Component: BrowserView,
  toText: (d) => [d.title, d.url].filter(Boolean).join('\n')
})
