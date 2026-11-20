import { useEffect, useRef } from 'react'
import { Video as VideoIcon } from 'lucide-react'
import type { AssetInfo } from '@shared/api'
import { Bookmarks, type Bookmark } from '../videolink/Bookmarks'
import { elementControl, registerControl } from '../videolink/player'
import '../videolink/style.css'
import { registerNode } from '../registry'
import type { NodeViewProps } from '../types'
import { assetUrl, fitSize, MissingAsset } from '../media/assets'
import '../media/style.css'

interface VideoData {
  asset: AssetInfo | null
  loop: boolean
  muted: boolean
  fit?: boolean
  bookmarks?: Bookmark[]
}

function VideoView({ node, update, updateQuiet, selected }: NodeViewProps<VideoData>): JSX.Element {
  const d = node.data
  const el = useRef<HTMLVideoElement>(null)
  useEffect(() => registerControl(node.id, elementControl(() => el.current)), [node.id])
  if (!d.asset) return <MissingAsset name="video" />
  return (
    <div className="pb-video">
      <video
        ref={el}
        className={selected ? 'nodrag nowheel' : ''}
        src={assetUrl(d.asset)}
        controls={selected}
        loop={d.loop}
        muted={d.muted}
        preload="metadata"
        onLoadedMetadata={(e) => {
          const v = e.currentTarget
          if (!d.fit || !v.videoWidth) return
          const s = fitSize(v.videoWidth, v.videoHeight, 560, 420)
          updateQuiet((n) => {
            n.w = s.w
            n.h = s.h + 24
            delete (n.data as VideoData).fit
          })
        }}
      />
      <div className="pb-video-title">{d.asset.name}</div>
      {selected && (
        <Bookmarks
          bookmarks={d.bookmarks ?? []}
          update={(fn, key) => update((x) => { x.bookmarks = x.bookmarks ?? []; fn(x.bookmarks) }, key)}
          control={() => elementControl(() => el.current)}
          openAt={(t) => elementControl(() => el.current).seek(t)}
        />
      )}
    </div>
  )
}

registerNode<VideoData>({
  type: 'video',
  label: 'Video',
  icon: VideoIcon,
  category: 'media',
  description: 'A video player. Drop a video file onto the board. Select it to show the controls.',
  defaultSize: { w: 480, h: 300 },
  minSize: { w: 160, h: 100 },
  dataVersion: 1,
  editable: false,
  hidden: true,
  createData: () => ({ asset: null, loop: false, muted: false }),
  Component: VideoView,
  toText: (d) => [d.asset?.name ?? 'Video', ...(d.bookmarks ?? []).map((b) => b.label)].join('\n'),
  assetRefs: (d) => (d.asset ? [d.asset.id] : []),
  dropPriority: 20,
  fromDrop: (f) => (f.asset && /^video\//.test(f.asset.mime) ? { asset: f.asset, loop: false, muted: false, fit: true } : null)
})
