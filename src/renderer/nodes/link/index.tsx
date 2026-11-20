import { useEffect, useState } from 'react'
import { Link2, ExternalLink, RefreshCw, Globe, Clapperboard } from 'lucide-react'
import { parseVideoUrl } from '@shared/video'
import { convertNode, videoDataFromRef } from '../videolink/convert'
import { registerNode } from '../registry'
import { NODE_DEFAULTS } from '@shared/nodeDefaults'
import type { NodeViewProps } from '../types'

interface LinkData {
  url: string
  title?: string
  description?: string
  image?: string
  favicon?: string
  siteName?: string
  fetchedAt?: string
}

function host(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}

function LinkView({ node, boardId, update, updateQuiet, editing, setEditing }: NodeViewProps<LinkData>): JSX.Element {
  const d = node.data
  const [loading, setLoading] = useState(false)
  const [imgOk, setImgOk] = useState(true)
  const refresh = async (quiet = false): Promise<void> => {
    if (!d.url) return
    setLoading(true)
    try {
      const p = await window.pb.link.preview(d.url)
      const write = (fn: (x: LinkData) => void): void => (quiet ? updateQuiet((n) => fn(n.data)) : update(fn))
      write((x) => {
        x.title = p.title
        x.description = p.description
        x.image = p.image
        x.favicon = p.favicon
        x.siteName = p.siteName
        x.fetchedAt = new Date().toISOString()
      })
    } finally {
      setLoading(false)
    }
  }
  useEffect(() => {
    if (d.url && !d.fetchedAt) void refresh(true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [d.url])

  if (editing || !d.url) {
    return (
      <form
        className="pb-link-edit"
        onSubmit={(e) => {
          e.preventDefault()
          const v = (new FormData(e.currentTarget).get('url') as string).trim()
          const url = /^https?:\/\//i.test(v) ? v : v ? 'https://' + v : ''
          update((x) => {
            x.url = url
            delete x.fetchedAt
          })
          setEditing(false)
        }}
      >
        <Globe size={16} />
        <input name="url" autoFocus defaultValue={d.url} placeholder="Paste a web address" className="nodrag" />
      </form>
    )
  }
  return (
    <div className="pb-link">
      {d.image && imgOk && <img className="pb-link-image" src={d.image} alt="" onError={() => setImgOk(false)} draggable={false} />}
      <div className="pb-link-body">
        <div className="pb-link-site">
          {d.favicon && <img src={d.favicon} alt="" width={14} height={14} onError={(e) => ((e.target as HTMLImageElement).style.display = 'none')} />}
          <span>{d.siteName ?? host(d.url)}</span>
        </div>
        <div className="pb-link-title">{d.title ?? d.url}</div>
        {d.description && <div className="pb-link-desc">{d.description}</div>}
      </div>
      <div className="pb-link-actions nodrag">
        {parseVideoUrl(d.url) && (
          <button
            className="pb-icon-btn pb-link-video"
            title="Show as video"
            onClick={() => {
              const ref = parseVideoUrl(d.url)
              if (ref) convertNode(boardId, node.id, 'videolink', videoDataFromRef(d.url, ref), Math.max(node.h, 300))
            }}
          >
            <Clapperboard size={14} />
          </button>
        )}
        <button className="pb-icon-btn" title="Refresh preview" onClick={() => void refresh()}>
          <RefreshCw size={14} className={loading ? 'spin' : ''} />
        </button>
        <button className="pb-icon-btn" title="Open in your browser" onClick={() => void window.pb.app.openExternal(d.url)}>
          <ExternalLink size={14} />
        </button>
      </div>
    </div>
  )
}

registerNode<LinkData>({
  type: 'link',
  label: 'Link',
  icon: Link2,
  category: 'data',
  description: 'A web link shown as a preview card.',
  defaultSize: { w: 320, h: 260 },
  minSize: { w: 200, h: 90 },
  dataVersion: 1,
  createData: NODE_DEFAULTS.link,
  Component: LinkView,
  toText: (d) => [d.title, d.url, d.description].filter(Boolean).join('\n'),
  dropPriority: 10,
  fromDrop: (f) => (f.url ? { url: f.url } : null)
})
