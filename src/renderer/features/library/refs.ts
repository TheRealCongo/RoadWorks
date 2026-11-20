import type { LibraryRef } from '@shared/model'
import { assetUrl } from '../../nodes/media/assets'

/** Turns a built-in icon reference into an image URL (data: SVG). Installed by the library feature. */
type IconResolver = (set: string, name: string) => string | null

let iconResolver: IconResolver = () => null
const listeners = new Set<() => void>()

export function setIconResolver(r: IconResolver): void {
  iconResolver = r
  for (const l of listeners) l()
}

/** Called when the resolver changes (icon sets finished loading), so views can re-render. */
export function onIconResolverChange(cb: () => void): () => void {
  listeners.add(cb)
  return () => listeners.delete(cb)
}

/** An <img>/<image> URL for any library reference, or null while icon sets are not loaded. */
export function libraryRefUrl(ref: LibraryRef): string | null {
  if (ref.kind === 'asset') return assetUrl(ref.asset)
  return iconResolver(ref.set, ref.name)
}
