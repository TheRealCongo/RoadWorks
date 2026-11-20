import { describe, it, expect } from 'vitest'
import { computePeaks } from '../../../src/renderer/nodes/audio/peaks'

describe('computePeaks', () => {
  it('returns one peak per bucket in 0-1', () => {
    const ch = new Float32Array(1000).map((_, i) => Math.sin(i / 10) * (i < 500 ? 0.2 : 0.9))
    const p = computePeaks(ch, 10)
    expect(p).toHaveLength(10)
    expect(Math.max(...p.slice(0, 5))).toBeLessThan(0.25)
    expect(Math.max(...p.slice(5))).toBeGreaterThan(0.8)
  })
})
