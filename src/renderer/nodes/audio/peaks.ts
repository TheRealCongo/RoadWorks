/** Max absolute sample per bucket, 0-1. */
export function computePeaks(channel: Float32Array, buckets: number): number[] {
  const size = Math.max(1, Math.floor(channel.length / buckets))
  const out: number[] = []
  for (let b = 0; b < buckets; b++) {
    let m = 0
    const end = Math.min(channel.length, (b + 1) * size)
    for (let i = b * size; i < end; i += 4) m = Math.max(m, Math.abs(channel[i]))
    out.push(Math.round(m * 1000) / 1000)
  }
  return out
}
