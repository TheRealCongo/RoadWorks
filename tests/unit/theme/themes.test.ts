import { describe, it, expect } from 'vitest'
import { APP_COLOUR, BUILTIN_THEMES, DEFAULT_THEME_ID, THEME_EXTRAS, THEME_TOKENS, canvasVars, currentThemeId, validateTheme, findTheme, consoleVars } from '../../../src/renderer/features/theme/themes'
import { DEFAULT_SETTINGS } from '../../../src/shared/api'

describe('themes', () => {
  it('every builtin theme defines every token as hex', () => {
    for (const t of BUILTIN_THEMES) for (const k of [...THEME_TOKENS, ...THEME_EXTRAS]) expect(t.tokens[k], `${t.id}.${k}`).toMatch(/^#[0-9a-f]{6}$/i)
  })
  it('the built-in themes are Light, Dark and High contrast, with Light the default', () => {
    expect(BUILTIN_THEMES.map((t) => t.name)).toEqual(['Light', 'Dark', 'High contrast'])
    expect(DEFAULT_THEME_ID).toBe('light')
    expect(DEFAULT_SETTINGS.themeId).toBe('light')
  })
  it('validateTheme fills missing and invalid tokens', () => {
    const t = validateTheme({ name: 'Mine', tokens: { accent: '#ff0000', text: 'red' } })
    expect(t.tokens.accent).toBe('#ff0000')
    expect(t.tokens.text).toBe(BUILTIN_THEMES[0].tokens.text)
    expect(t.id).toMatch(/^custom-/)
  })
  it('validateTheme keeps the optional Spine colours from a theme file and ignores bad ones', () => {
    const t = validateTheme({ name: 'Mine', tokens: { dim: '#123456', faint: 'nope' } })
    expect(t.tokens.dim).toBe('#123456')
    expect(t.tokens.faint).toBeUndefined()
    expect(consoleVars(t)['--dim']).toBe('#123456')
    expect(consoleVars(t)['--faint']).toMatch(/^#[0-9a-f]{6}$/)
  })
  it('validateTheme rejects junk', () => {
    expect(() => validateTheme(null)).toThrow()
    expect(() => validateTheme({ tokens: {} })).toThrow(/name/)
  })
  it('findTheme falls back to the default', () => {
    expect(findTheme('nope', []).id).toBe('light')
  })
  it('old theme ids saved in settings map to the new themes', () => {
    for (const old of ['map-table', 'console', 'midnight', 'od-green']) {
      expect(currentThemeId(old), old).toBe('dark')
      expect(findTheme(old, []).id, old).toBe('dark')
    }
    expect(findTheme('paper', []).id).toBe('light')
    expect(findTheme('high-contrast', []).id).toBe('high-contrast')
    const custom = validateTheme({ id: 'custom-x', name: 'Mine', tokens: {} })
    expect(findTheme('custom-x', [custom]).id).toBe('custom-x')
  })
  it('every theme starts with the RoadWorks colour as its App colour, and the stylesheet gets the Spine colours', () => {
    expect(APP_COLOUR).toBe('#0FA3A0')
    const light = consoleVars(BUILTIN_THEMES[0])
    expect(light).toMatchObject({ '--bg': '#F4F6F8', '--surface': '#FFFFFF', '--card': '#F4F6F8', '--field': '#FFFFFF', '--rule': '#DADFE4', '--fg': '#14171B', '--dim': '#666E77', '--faint': '#A3AAB1', '--accent': '#0FA3A0', '--app': '#0FA3A0', '--accent-rgb': '15, 163, 160', '--on-app': '#14171B' })
    for (const t of BUILTIN_THEMES) {
      expect(t.tokens.accent, t.id).toBe(APP_COLOUR)
      const c = consoleVars(t)
      expect(c['--accent-rgb'], t.id).toMatch(/^\d+, \d+, \d+$/)
      expect(c['--app'], t.id).toBe(c['--accent'])
      for (const k of ['--dim', '--faint', '--lift']) expect(c[k], `${t.id} ${k}`).toMatch(/^#[0-9a-f]{6}$/i)
    }
  })
  it('the canvas keeps the dark ground under Light, and follows Dark and High contrast', () => {
    expect(canvasVars(BUILTIN_THEMES[0])['--cv-text']).toBe(BUILTIN_THEMES[1].tokens.text)
    expect(canvasVars(BUILTIN_THEMES[2])['--cv-text']).toBe('#FFFFFF')
  })
})
