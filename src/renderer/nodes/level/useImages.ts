import { useEffect, useState } from 'react'
import type { AssetInfo } from '@shared/api'

/** Loads an image element from a window.pb asset URL. */
export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error(`Could not load image: ${src}`))
    img.src = src
  })
}

/** Keeps an HTMLImageElement per tileset asset id, reloaded when the asset map changes. */
export function useLevelImages(images: Record<string, AssetInfo>): Record<string, HTMLImageElement> {
  const [map, setMap] = useState<Record<string, HTMLImageElement>>({})
  useEffect(() => {
    const entries = Object.entries(images)
    if (entries.length === 0) {
      setMap({})
      return
    }
    let cancelled = false
    let pending = entries.length
    const next: Record<string, HTMLImageElement> = {}
    for (const [id, asset] of entries) {
      const img = new Image()
      img.onload = () => {
        if (cancelled) return
        next[id] = img
        if (--pending === 0) setMap(next)
      }
      img.onerror = () => {
        if (cancelled) return
        if (--pending === 0) setMap(next)
      }
      img.src = window.pb.asset.url(asset.id, asset.ext)
    }
    return () => {
      cancelled = true
    }
  }, [images])
  return map
}
