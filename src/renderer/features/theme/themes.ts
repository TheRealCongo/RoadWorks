import type { ThemeDef } from '@shared/api'

export const THEME_TOKENS = [
  'bg', 'panel', 'panel2', 'border', 'text', 'textDim', 'accent', 'accentText',
  'canvas', 'gridMinor', 'gridMajor', 'node', 'nodeBorder', 'nodeHeader', 'edge', 'selection',
  'danger', 'ok', 'warn',
  'sticky1', 'sticky2', 'sticky3', 'sticky4', 'sticky5', 'sticky6', 'stickyText',
  'catText', 'catTasks', 'catMedia', 'catData', 'catGamedev', 'catLayout'
] as const
export type ThemeToken = (typeof THEME_TOKENS)[number]

export const TOKEN_LABELS: Record<ThemeToken, string> = {
  bg: 'App background', panel: 'Panels', panel2: 'Raised panels', border: 'Borders', text: 'Text',
  textDim: 'Secondary text', accent: 'App colour', accentText: 'Text on app colour', canvas: 'Canvas',
  gridMinor: 'Grid lines', gridMajor: 'Major grid lines', node: 'Node surface', nodeBorder: 'Node border',
  nodeHeader: 'Node header', edge: 'Connections', selection: 'Selection', danger: 'Danger', ok: 'Success',
  warn: 'Warning', sticky1: 'Sticky 1', sticky2: 'Sticky 2', sticky3: 'Sticky 3', sticky4: 'Sticky 4',
  sticky5: 'Sticky 5', sticky6: 'Sticky 6', stickyText: 'Sticky text', catText: 'Text nodes',
  catTasks: 'Task nodes', catMedia: 'Media nodes', catData: 'Data nodes', catGamedev: 'Game dev nodes',
  catLayout: 'Layout nodes'
}

type Tokens = Record<ThemeToken, string>

/** Three more colours a theme may set (the Spine's Labels, Faint text and Fields); a theme without them gets them derived. */
export const THEME_EXTRAS = ['dim', 'faint', 'field'] as const
export type ThemeExtra = (typeof THEME_EXTRAS)[number]

/** RoadWorks' colour (WORKS-IDENTITY.md): the App colour every built-in theme starts with. */
export const APP_COLOUR = '#0FA3A0'
/** Text on the app colour, picked by contrast. */
const ON_APP = '#14171B'

/**
 * The canvas keeps its own dark ground in every theme (the Spine spec): near-black surface, grid, nodes, sticky notes
 * and node colours. Light changes the bars and panels around it, not this.
 */
const canvasGround = {
  canvas: '#0e1216', gridMinor: '#151a20', gridMajor: '#1c232b', node: '#171c22', nodeBorder: '#2c343d', nodeHeader: '#1d232a',
  edge: '#8a96a3', selection: APP_COLOUR,
  sticky1: '#f4dd7a', sticky2: '#f2b48a', sticky3: '#a9d9a0', sticky4: '#9cc8ec', sticky5: '#d6b2ea', sticky6: '#ececec',
  stickyText: '#1d2125',
  catText: '#9cb4c9', catTasks: '#7fc39a', catMedia: '#d99a6c', catData: '#8fa4e8', catGamedev: '#c98fd6', catLayout: '#a4adb6'
}

const lightTokens: Tokens = {
  ...canvasGround, bg: '#F4F6F8', panel: '#FFFFFF', panel2: '#F4F6F8', border: '#DADFE4', text: '#14171B', textDim: '#555D66',
  accent: APP_COLOUR, accentText: ON_APP, danger: '#C9362B', ok: '#24764A', warn: '#9A5B00'
}
const darkTokens: Tokens = {
  ...canvasGround, bg: '#16181B', panel: '#1C1E21', panel2: '#24272B', border: '#383C41', text: '#E5E7E9', textDim: '#A8AFB5',
  accent: APP_COLOUR, accentText: ON_APP, danger: '#F0645A', ok: '#4CC27A', warn: '#E9A23B'
}
const highContrastTokens: Tokens = {
  ...canvasGround, bg: '#000000', panel: '#000000', panel2: '#0D0D0D', border: '#FFFFFF', text: '#FFFFFF', textDim: '#E6E6E6',
  accent: APP_COLOUR, accentText: ON_APP, danger: '#FF5555', ok: '#55FF88', warn: '#FFB000',
  canvas: '#000000', gridMinor: '#1c1c1c', gridMajor: '#3a3a3a', node: '#000000', nodeBorder: '#ffffff', nodeHeader: '#1a1a1a', edge: '#ffffff',
  sticky1: '#ffe94d', sticky2: '#ffb37a', sticky3: '#8cff8c', sticky4: '#7ad0ff', sticky5: '#e19cff', sticky6: '#ffffff', stickyText: '#000000',
  catText: '#7ad0ff', catTasks: '#55ff88', catMedia: '#ffb37a', catData: '#9ca8ff', catGamedev: '#ff8cf0', catLayout: '#ffffff'
}

export const BUILTIN_THEMES: ThemeDef[] = [
  { id: 'light', name: 'Light', dark: false, tokens: { ...lightTokens, dim: '#666E77', faint: '#A3AAB1', field: '#FFFFFF' } },
  { id: 'dark', name: 'Dark', dark: true, tokens: { ...darkTokens, dim: '#8A929A', faint: '#5A6168', field: '#1C1E21' } },
  { id: 'high-contrast', name: 'High contrast', dark: true, tokens: { ...highContrastTokens, dim: '#CCCCCC', faint: '#9A9A9A', field: '#000000' } }
]

export const DEFAULT_THEME_ID = 'light'

/** Theme ids saved by earlier versions (map-table was the old Console default), and the theme each one is now. */
const LEGACY_THEME_IDS: Record<string, string> = { 'map-table': 'dark', console: 'dark', midnight: 'dark', 'od-green': 'dark', paper: 'light' }

/** A saved theme id as it is today: an old built-in id becomes its replacement; anything else stays. */
export function currentThemeId(id: string): string {
  return LEGACY_THEME_IDS[id] ?? id
}

const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i

/** Accepts a parsed theme file; fills missing or invalid tokens from the default theme. */
export function validateTheme(raw: unknown): ThemeDef {
  if (typeof raw !== 'object' || raw === null) throw new Error('Theme file is not a JSON object')
  const r = raw as Record<string, any>
  if (typeof r.name !== 'string' || !r.name.trim()) throw new Error('Theme has no name')
  const base = BUILTIN_THEMES[0].tokens
  const tokens = {} as Record<string, string>
  const src = typeof r.tokens === 'object' && r.tokens ? r.tokens : {}
  for (const t of THEME_TOKENS) tokens[t] = typeof src[t] === 'string' && HEX.test(src[t]) ? src[t] : base[t]
  for (const t of THEME_EXTRAS) if (typeof src[t] === 'string' && HEX.test(src[t])) tokens[t] = src[t]
  return {
    id: typeof r.id === 'string' && r.id ? r.id : 'custom-' + Math.random().toString(36).slice(2, 10),
    name: r.name.trim(),
    dark: typeof r.dark === 'boolean' ? r.dark : true,
    tokens
  }
}

export function findTheme(id: string, custom: ThemeDef[]): ThemeDef {
  const now = currentThemeId(id)
  return custom.find((t) => t.id === id) ?? BUILTIN_THEMES.find((t) => t.id === now) ?? BUILTIN_THEMES[0]
}

type RGB = [number, number, number]
const rgbOf = (hex: string): RGB => {
  const h = hex.length === 4 ? `#${hex[1]}${hex[1]}${hex[2]}${hex[2]}${hex[3]}${hex[3]}` : hex
  return [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) || 0) as RGB
}
const hexOf = (c: RGB): string => '#' + c.map((x) => Math.round(Math.min(255, Math.max(0, x))).toString(16).padStart(2, '0')).join('')
/** a toward b by t (0 = a, 1 = b). */
const mix = (a: RGB, b: RGB, t: number): RGB => a.map((x, i) => x + (b[i] - x) * t) as RGB

/**
 * The console stylesheet's variables (ClipWorks' names: --bg, --surface, --accent-rgb, ...) from a RoadWorks theme,
 * so the bars, panes and buttons follow whichever theme is picked.
 */
export function consoleVars(t: ThemeDef): Record<string, string> {
  const tok = (k: ThemeToken): string => t.tokens[k] ?? BUILTIN_THEMES[0].tokens[k]
  const extra = (k: ThemeExtra, fallback: string): string => (HEX.test(t.tokens[k] ?? '') ? t.tokens[k] : fallback)
  const bg = rgbOf(tok('bg'))
  const fg = rgbOf(tok('text')).join(', ')
  const muted = rgbOf(tok('textDim'))
  const accent = rgbOf(tok('accent'))
  return {
    '--bg': tok('bg'),
    '--surface': tok('panel'),
    '--card': tok('panel2'),
    '--field': extra('field', tok('canvas')),
    '--rule': tok('border'),
    '--rule-soft': `rgba(${fg}, 0.06)`,
    '--frame': `rgba(${fg}, 0.07)`,
    '--outline': `rgba(${fg}, 0.14)`,
    '--fg': tok('text'),
    '--muted': tok('textDim'),
    '--dim': extra('dim', hexOf(mix(muted, bg, 0.36))),
    '--faint': extra('faint', hexOf(mix(muted, bg, 0.64))),
    '--accent': tok('accent'),
    '--accent-rgb': accent.join(', '),
    '--on-accent': tok('accentText'),
    // The spine, primary buttons and the current tab use the app colour; --accent is the same colour under the older name.
    '--app': tok('accent'),
    '--on-app': tok('accentText'),
    // Studio lifts toward white for hover text on dark surfaces; on light ones the lift goes darker instead.
    '--lift': hexOf(t.dark ? mix(accent, [255, 255, 255], 0.45) : mix(accent, [0, 0, 0], 0.38)),
    '--on': tok('ok'),
    '--off': tok('danger'),
    '--warn': tok('warn'),
    // Rec red is only for recording: the light red on Light, the theme's own red otherwise.
    '--rec': t.dark ? tok('danger') : '#C9362B'
  }
}

/** What the canvas reads for text, borders and panels inside it (--cv-*), so it keeps its dark ground under Light. */
const CANVAS_CHROME = ['bg', 'panel', 'panel2', 'border', 'text', 'textDim', 'danger', 'ok', 'warn'] as const
export function canvasVars(t: ThemeDef): Record<string, string> {
  const dark = BUILTIN_THEMES[1].tokens
  const src = t.id === 'light' ? dark : t.tokens
  return Object.fromEntries(CANVAS_CHROME.map((k) => ['--cv-' + k, src[k] ?? dark[k]]))
}

export function applyTheme(t: ThemeDef, el: HTMLElement = document.documentElement): void {
  for (const k of THEME_TOKENS) el.style.setProperty('--pb-' + k, t.tokens[k] ?? BUILTIN_THEMES[0].tokens[k])
  for (const [k, v] of Object.entries(consoleVars(t))) el.style.setProperty(k, v)
  for (const [k, v] of Object.entries(canvasVars(t))) el.style.setProperty(k, v)
  el.dataset.theme = t.dark ? 'dark' : 'light'
  el.dataset.themeId = t.id
  el.style.colorScheme = t.dark ? 'dark' : 'light'
}
