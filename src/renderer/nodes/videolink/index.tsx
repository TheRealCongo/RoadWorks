import { useEffect, useRef } from 'react'
import { Clapperboard, Play, Link2, Globe, X } from 'lucide-react'
import type { AssetInfo } from '@shared/api'
import { NODE_DEFAULTS } from '@shared/nodeDefaults'
import { embedUrlFor, formatTimestamp, parseVideoUrl, withTimestamp, type VideoProvider, type VideoRef } from '@shared/video'
import { videoDataFromRef } from './convert'
import { registerNode } from '../registry'
import type { NodeViewProps } from '../types'
import { assetUrl } from '../media/assets'
import { useWorkspace } from '../../store/workspace'
import { useBrowserPanel } from '../../features/browser/BrowserPanel'
import { Bookmarks } from './Bookmarks'
import { convertNode, type VideoLinkData } from './convert'
import { controlFor, elementControl, registerControl, usePlaying, vimeoControl, youtubeControl } from './player'
import '../media/style.css'
import './style.css'

const PROVIDER_LABEL: Record<VideoProvider, string> = {
  youtube: 'YouTube',
  vimeo: 'Vimeo',
  twitch: 'Twitch',
  streamable: 'Streamable',
  dailymotion: 'Dailymotion',
  direct: 'Video file'
}

function refOf(d: VideoLinkData): VideoRef | null {
  return parseVideoUrl(d.url)
}

function Player({ node, startAt }: { node: { id: string; data: VideoLinkData }; startAt: number | null }): JSX.Element {
  const d = node.data
  const frame = useRef<HTMLIFrameElement>(null)
  const video = useRef<HTMLVideoElement>(null)
  const ref = refOf(d)
  const src = ref ? (d.provider === 'direct' ? ref.embedUrl : embedUrlFor(ref, startAt ?? d.start)) : undefined

  useEffect(() => {
    if (d.provider === 'direct') return registerControl(node.id, elementControl(() => video.current))
    if (d.provider !== 'youtube' && d.provider !== 'vimeo') return
    const c = d.provider === 'youtube' ? youtubeControl(() => frame.current) : vimeoControl(() => frame.current)
    const onMsg = (e: MessageEvent): void => c.onMessage(e)
    window.addEventListener('message', onMsg)
    const off = registerControl(node.id, c.control)
    // Keep saying hello until the player answers; it ignores messages sent before it is ready.
    const hello = setInterval(() => c.hello(), 700)
    c.hello()
    return () => {
      clearInterval(hello)
      window.removeEventListener('message', onMsg)
      off()
    }
  }, [node.id, d.provider])

  if (!src) return <div className="pb-vlink-noembed">This video can’t play inside a board.</div>
  if (d.provider === 'direct') {
    return (
      <video
        ref={video}
        className="pb-vlink-player nodrag nowheel"
        src={src}
        controls
        autoPlay
        onLoadedMetadata={(e) => {
          const t = startAt ?? d.start
          if (t) e.currentTarget.currentTime = t
        }}
      />
    )
  }
  return (
    <iframe
      ref={frame}
      className="pb-vlink-player nodrag nowheel"
      src={src + (src.includes('?') ? '&' : '?') + 'autoplay=1'}
      title={d.title ?? 'Video'}
      allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
      allowFullScreen
      referrerPolicy="strict-origin-when-cross-origin"
      sandbox="allow-scripts allow-same-origin allow-presentation allow-popups"
    />
  )
}

function VideoLinkView({ node, boardId, selected, update, updateQuiet }: NodeViewProps<VideoLinkData>): JSX.Element {
  const d = node.data
  const playing = usePlaying((s) => (s.nodeId === node.id ? s : null))
  const ref = refOf(d)

  useEffect(() => {
    if (!d.url || d.fetchedAt) return
    let live = true
    void window.pb.video
      .meta(d.url)
      .catch(() => ({ thumb: null }) as { title?: string; channel?: string; thumb: AssetInfo | null })
      .then((m) => {
        if (!live) return
        updateQuiet((n) => {
          if (m.title) n.data.title = m.title
          if (m.channel) n.data.channel = m.channel
          if (m.thumb) n.data.thumb = m.thumb
          n.data.fetchedAt = new Date().toISOString()
        })
      })
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [d.url, d.fetchedAt])

  // Deselecting stops the player.
  useEffect(() => {
    if (!selected && playing) usePlaying.getState().stop()
  }, [selected, playing])

  const canEmbed = d.provider !== 'twitch' && !!ref
  const play = (at: number | null = null): void => {
    if (!canEmbed) return useBrowserPanel.getState().show(d.url)
    useWorkspace.getState().setSelection([node.id])
    usePlaying.getState().play(node.id, at)
  }

  return (
    <div className={`pb-vlink provider-${d.provider}`}>
      <div className="pb-vlink-media">
        {playing ? (
          <>
            <Player node={node} startAt={playing.startAt} />
            <button className="pb-vlink-close nodrag" title="Stop (Esc)" onClick={() => usePlaying.getState().stop()}>
              <X size={14} />
            </button>
          </>
        ) : (
          <>
            {d.thumb ? <img className="pb-vlink-thumb" src={assetUrl(d.thumb)} alt="" draggable={false} /> : <div className="pb-vlink-thumb placeholder" />}
            <button className="pb-vlink-play nodrag" title={canEmbed ? 'Play' : 'Open in the browser panel'} onClick={() => play()}>
              {canEmbed ? <Play size={26} fill="currentColor" /> : <Globe size={24} />}
            </button>
            {d.start ? <span className="pb-vlink-start">from {formatTimestamp(d.start)}</span> : null}
          </>
        )}
      </div>
      <div className="pb-vlink-info">
        <div className="pb-vlink-text">
          <div className="pb-vlink-title" title={d.title ?? d.url}>{d.title ?? d.url}</div>
          <div className="pb-vlink-sub">
            {PROVIDER_LABEL[d.provider]}
            {d.channel ? ` · ${d.channel}` : ''}
            {d.bookmarks.length ? ` · ${d.bookmarks.length} bookmark${d.bookmarks.length === 1 ? '' : 's'}` : ''}
          </div>
        </div>
        {selected && (
          <div className="pb-vlink-actions nodrag">
            <button className="pb-icon-btn" title="Open in your browser" onClick={() => void window.pb.app.openExternal(d.url)}>
              <Globe size={14} />
            </button>
            <button className="pb-icon-btn" title="Show as link card" onClick={() => convertNode(boardId, node.id, 'link', { url: d.url })}>
              <Link2 size={14} />
            </button>
          </div>
        )}
      </div>
      {selected && canEmbed && (
        <Bookmarks
          bookmarks={d.bookmarks}
          update={(fn, key) => update((x) => { x.bookmarks = x.bookmarks ?? []; fn(x.bookmarks) }, key)}
          control={() => (usePlaying.getState().nodeId === node.id ? controlFor(node.id) : null)}
          openAt={(t) => play(t)}
          linkFor={ref && d.provider !== 'direct' ? (t) => withTimestamp(ref, t) : undefined}
        />
      )}
    </div>
  )
}

registerNode<VideoLinkData>({
  type: 'videolink',
  label: 'Video link',
  icon: Clapperboard,
  category: 'media',
  description: 'A YouTube, Vimeo, Twitch or web video with a thumbnail, in-place playback and bookmarks.',
  defaultSize: { w: 480, h: 330 },
  minSize: { w: 240, h: 180 },
  dataVersion: 1,
  editable: false,
  createData: NODE_DEFAULTS.videolink as () => VideoLinkData,
  Component: VideoLinkView,
  toText: (d) => [d.title || d.url, d.url, d.channel ?? '', ...(d.bookmarks ?? []).map((b) => b.label)].filter(Boolean).join('\n'),
  dropPriority: 20,
  fromDrop: (f) => {
    const raw = (f.url ?? f.text ?? '').trim()
    if (!/^https?:\/\//i.test(raw) || /\s/.test(raw)) return null
    const ref = parseVideoUrl(raw)
    return ref ? videoDataFromRef(raw, ref) : null
  }
})
