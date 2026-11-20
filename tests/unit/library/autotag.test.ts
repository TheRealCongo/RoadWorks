import { describe, it, expect } from 'vitest'
import { autoTags, hueName, sizeClass, wordsFrom } from '../../../src/shared/library/autotag'

describe('autotag', () => {
  it('splits file names into lower-case words, dropping the extension and pure numbers', () => {
    expect(wordsFrom('Tank-Green.png')).toEqual(['tank', 'green'])
    expect(wordsFrom('my_Icon_2024.svg')).toEqual(['my', 'icon'])
    expect(wordsFrom('RallyPoint.webp')).toEqual(['rally', 'point'])
    expect(wordsFrom('123')).toEqual([])
  })

  it('collects folder names and dedupes', () => {
    const r = autoTags({ fileName: 'tank.png', folders: ['vehicles', 'Armor'], w: 100, h: 100, colorCount: 40, hasAlpha: false, dominantRgb: null })
    expect(r.tags).toContain('vehicles')
    expect(r.tags).toContain('armor')
    expect(r.tags).toContain('tank')
    expect(new Set(r.tags).size).toBe(r.tags.length)
  })

  it('marks pixel for small sizes or few colours', () => {
    expect(autoTags({ fileName: 'a.png', folders: [], w: 64, h: 64, colorCount: 100, hasAlpha: false, dominantRgb: null }).pixel).toBe(true)
    expect(autoTags({ fileName: 'a.png', folders: [], w: 512, h: 512, colorCount: 16, hasAlpha: false, dominantRgb: null }).pixel).toBe(true)
    expect(autoTags({ fileName: 'a.png', folders: [], w: 512, h: 512, colorCount: 0, hasAlpha: false, dominantRgb: null }).pixel).toBe(false)
    expect(autoTags({ fileName: 'a.png', folders: [], w: 512, h: 512, colorCount: 17, hasAlpha: false, dominantRgb: null }).pixel).toBe(false)
  })

  it('adds transparent and size class tags', () => {
    const r = autoTags({ fileName: 'x.png', folders: [], w: 40, h: 40, colorCount: 30, hasAlpha: true, dominantRgb: null })
    expect(r.tags).toContain('transparent')
    expect(r.tags).toContain('small')
    expect(autoTags({ fileName: 'x.png', folders: [], w: 300, h: 300, colorCount: 30, hasAlpha: false, dominantRgb: null }).tags).toContain('medium')
    expect(autoTags({ fileName: 'x.png', folders: [], w: 900, h: 900, colorCount: 30, hasAlpha: false, dominantRgb: null }).tags).toContain('large')
  })

  it('classifies sizes by their longest edge', () => {
    expect(sizeClass(64, 10)).toBe('small')
    expect(sizeClass(512, 10)).toBe('medium')
    expect(sizeClass(513, 10)).toBe('large')
  })
})

describe('hue names', () => {
  it('names the common hues', () => {
    expect(hueName([255, 0, 0])).toBe('red')
    expect(hueName([255, 140, 0])).toBe('orange')
    expect(hueName([255, 230, 0])).toBe('yellow')
    expect(hueName([0, 200, 0])).toBe('green')
    expect(hueName([0, 180, 180])).toBe('teal')
    expect(hueName([0, 80, 255])).toBe('blue')
    expect(hueName([150, 0, 220])).toBe('purple')
    expect(hueName([255, 120, 200])).toBe('pink')
  })

  it('names achromatic and dark colours', () => {
    expect(hueName([120, 60, 20])).toBe('brown')
    expect(hueName([128, 128, 128])).toBe('grey')
    expect(hueName([20, 20, 20])).toBe('black')
    expect(hueName([250, 250, 250])).toBe('white')
  })

  it('adds the hue of the dominant colour', () => {
    const r = autoTags({ fileName: 'x.png', folders: [], w: 100, h: 100, colorCount: 30, hasAlpha: false, dominantRgb: [0, 80, 255] })
    expect(r.tags).toContain('blue')
  })
})
