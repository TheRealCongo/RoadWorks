import { useEffect, useRef } from 'react'
import { ImagePlus } from 'lucide-react'
import type { LevelData, LevelTileset } from '@shared/level/tiled'
import { firstGids } from '@shared/level/tiled'
import { promptText } from '../../ui/dialogs'
import type { LevelNodeData } from './types'
import { drawTilesetTile } from './render'
import { loadImage } from './useImages'

function TileSwatch({ ts, local, imgEls }: { ts: LevelTileset; local: number; imgEls: Record<string, HTMLImageElement> }): JSX.Element {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const c = ref.current
    if (!c) return
    const ctx = c.getContext('2d')
    if (!ctx) return
    c.width = 32
    c.height = 32
    drawTilesetTile(ctx, ts, local, 32, imgEls)
  }, [ts, local, imgEls])
  return <canvas ref={ref} />
}

interface PaletteProps {
  level: LevelData
  imgEls: Record<string, HTMLImageElement>
  selectedGid: number
  onSelect(gid: number): void
  update(fn: (d: LevelNodeData) => void, mergeKey?: string): void
}

export function Palette({ level, imgEls, selectedGid, onSelect, update }: PaletteProps): JSX.Element {
  const gids = firstGids(level)

  const onImport = async (): Promise<void> => {
    const paths = await window.pb.app.pickFiles([{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif'] }], false)
    if (paths.length === 0) return
    const [asset] = await window.pb.asset.importPaths(paths)
    if (!asset) return
    const sizeStr = await promptText('Import tileset', { value: String(level.tileW), label: 'Tile size in pixels', okLabel: 'Import' })
    if (sizeStr === null) return
    const tileSize = Math.round(Number(sizeStr))
    if (!isFinite(tileSize) || tileSize <= 0) return
    const img = await loadImage(window.pb.asset.url(asset.id, asset.ext))
    const columns = Math.max(1, Math.floor(img.width / tileSize))
    const rows = Math.max(1, Math.floor(img.height / tileSize))
    const first = level.tilesets.reduce((n, ts) => n + ts.count, 0) + 1
    update((d) => {
      d.images[asset.id] = asset
      d.level.tilesets.push({
        id: asset.id,
        name: asset.name.replace(/\.[^.]+$/, '') || asset.name,
        kind: 'image',
        tileW: tileSize,
        tileH: tileSize,
        columns,
        count: columns * rows,
        imageAssetId: asset.id,
        imageW: img.width,
        imageH: img.height
      })
    })
    onSelect(first)
  }

  return (
    <div className="pb-level-tilesets">
      {level.tilesets.map((ts, i) => (
        <div key={ts.id}>
          <div className="pb-level-ts-head">{ts.name}</div>
          <div className="pb-level-ts-grid">
            {Array.from({ length: ts.count }, (_, local) => {
              const gid = gids[i] + local
              return (
                <button
                  key={local}
                  type="button"
                  className={`pb-level-ts-tile ${gid === selectedGid ? 'on' : ''}`}
                  title={ts.names?.[local] ?? `${ts.name} ${local + 1}`}
                  onClick={() => onSelect(gid)}
                >
                  <TileSwatch ts={ts} local={local} imgEls={imgEls} />
                </button>
              )
            })}
          </div>
        </div>
      ))}
      <button type="button" className="pb-level-import" onClick={() => void onImport()}>
        <ImagePlus size={14} /> Import tileset image…
      </button>
    </div>
  )
}
