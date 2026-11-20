import type { AssetInfo } from '@shared/api'
import type { LevelData } from '@shared/level/tiled'

/** Node data for the level editor. Kept as plain JSON in the board file. */
export interface LevelNodeData {
  title: string
  level: LevelData
  /** tileset id -> imported image asset, used to draw image tilesets. */
  images: Record<string, AssetInfo>
  /** PNG data URL (max 512 px wide) rendered when the focus editor closes. */
  thumb?: string
}
