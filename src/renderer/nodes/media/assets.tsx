import type { AssetInfo } from '@shared/api'

export function assetUrl(a: AssetInfo | undefined | null): string {
  return a ? window.pb.asset.url(a.id, a.ext) : ''
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`
  return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`
}

export function isAsset(a: unknown): a is AssetInfo {
  return !!a && typeof a === 'object' && typeof (a as AssetInfo).id === 'string' && /^[0-9a-f]{64}$/.test((a as AssetInfo).id)
}

/** Fits a natural size into a box, keeping the aspect ratio. */
export function fitSize(w: number, h: number, maxW: number, maxH: number): { w: number; h: number } {
  const k = Math.min(maxW / w, maxH / h, 1)
  return { w: Math.max(80, Math.round(w * k)), h: Math.max(60, Math.round(h * k)) }
}

/** Uploads canvas pixels as a PNG asset (thumbnails, captures). */
export async function canvasToAsset(c: HTMLCanvasElement, name: string): Promise<AssetInfo> {
  const blob: Blob = await new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('Could not render image'))), 'image/png'))
  return window.pb.asset.importBytes(new Uint8Array(await blob.arrayBuffer()), name)
}

export const MissingAsset = ({ name, onRelink }: { name: string; onRelink?: () => void }): JSX.Element => (
  <div className="pb-media-missing">
    <span>Missing file: {name}</span>
    {onRelink && (
      <button className="pb-btn small nodrag" onClick={onRelink}>
        Relink…
      </button>
    )}
  </div>
)
