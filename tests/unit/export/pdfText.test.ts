import { describe, it, expect, vi } from 'vitest'

;(globalThis as any).window = { pb: {} }
vi.mock('../../../src/renderer/nodes/registry', () => ({ getNodeDef: () => undefined }))
const { pdfSafe, wrapText } = await import('../../../src/renderer/features/export/exporters')

describe('PDF text helpers', () => {
  it('replaces characters the standard fonts cannot encode', () => {
    expect(pdfSafe('Phase “2” – café…')).toBe('Phase “2” – café…')
    expect(pdfSafe('Опер')).toBe('????')
    expect(pdfSafe('a\u0007b')).toBe('a?b')
  })

  it('wraps on words and hard-breaks long words', () => {
    const w = (s: string): number => s.length
    expect(wrapText('one two three four', 9, w)).toEqual(['one two', 'three', 'four'])
    expect(wrapText('abcdefghijkl', 5, w)).toEqual(['abcde', 'fghij', 'kl'])
    expect(wrapText('a\nb', 10, w)).toEqual(['a', 'b'])
  })
})
