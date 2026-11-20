import ms from 'milsymbol'

export const AFFILIATIONS = [
  { id: 'F', label: 'Friendly' },
  { id: 'H', label: 'Hostile' },
  { id: 'N', label: 'Neutral' },
  { id: 'U', label: 'Unknown' }
] as const

/** Unit types as 2525C dimension + function id. */
export const UNIT_TYPES = [
  { id: 'inf', label: 'Infantry', dim: 'G', fn: 'UCI---' },
  { id: 'mech', label: 'Mechanized infantry', dim: 'G', fn: 'UCIZ--' },
  { id: 'mot', label: 'Motorized infantry', dim: 'G', fn: 'UCIM--' },
  { id: 'sniper', label: 'Sniper', dim: 'G', fn: 'UCIS--' },
  { id: 'armor', label: 'Armor', dim: 'G', fn: 'UCA---' },
  { id: 'at', label: 'Anti-tank', dim: 'G', fn: 'UCAA--' },
  { id: 'recon', label: 'Reconnaissance', dim: 'G', fn: 'UCR---' },
  { id: 'arty', label: 'Artillery', dim: 'G', fn: 'UCF---' },
  { id: 'mortar', label: 'Mortar', dim: 'G', fn: 'UCFM--' },
  { id: 'ad', label: 'Air defence', dim: 'G', fn: 'UCD---' },
  { id: 'eng', label: 'Engineer', dim: 'G', fn: 'UCE---' },
  { id: 'avn', label: 'Aviation', dim: 'G', fn: 'UCV---' },
  { id: 'helo', label: 'Helicopter', dim: 'A', fn: 'MHA---' },
  { id: 'med', label: 'Medical', dim: 'G', fn: 'USM---' },
  { id: 'sup', label: 'Supply', dim: 'G', fn: 'USS---' },
  { id: 'maint', label: 'Maintenance', dim: 'G', fn: 'USX---' },
  { id: 'sig', label: 'Signal', dim: 'G', fn: 'UUS---' },
  { id: 'mp', label: 'Military police', dim: 'G', fn: 'UUM---' }
] as const

export const ECHELONS = [
  { id: '-', label: 'None' },
  { id: 'A', label: 'Team' },
  { id: 'B', label: 'Squad' },
  { id: 'C', label: 'Section' },
  { id: 'D', label: 'Platoon' },
  { id: 'E', label: 'Company' },
  { id: 'F', label: 'Battalion' },
  { id: 'G', label: 'Regiment' },
  { id: 'H', label: 'Brigade' }
] as const

export interface SymbolSpec {
  affiliation: (typeof AFFILIATIONS)[number]['id']
  unit: (typeof UNIT_TYPES)[number]['id']
  echelon: (typeof ECHELONS)[number]['id']
  hq: boolean
}

/** 15-character MIL-STD-2525C letter SIDC. */
export function buildSidc(s: SymbolSpec): string {
  const u = UNIT_TYPES.find((x) => x.id === s.unit) ?? UNIT_TYPES[0]
  return `S${s.affiliation}${u.dim}P${u.fn}${s.hq ? 'A' : '-'}${s.echelon}---`
}

export function parseSidc(sidc: string): SymbolSpec {
  const aff = (AFFILIATIONS.find((a) => a.id === sidc[1])?.id ?? 'F') as SymbolSpec['affiliation']
  const fn = sidc.slice(4, 10)
  const unit = (UNIT_TYPES.find((u) => u.fn === fn && u.dim === sidc[2])?.id ?? 'inf') as SymbolSpec['unit']
  const echelon = (ECHELONS.find((e) => e.id === sidc[11])?.id ?? '-') as SymbolSpec['echelon']
  return { affiliation: aff, unit, echelon, hq: sidc[10] === 'A' }
}

export interface RenderedSymbol {
  url: string
  w: number
  h: number
  ax: number
  ay: number
}

const cache = new Map<string, RenderedSymbol>()

/** Renders a symbol to an SVG data URL with its anchor (the point placed on the map). */
export function renderSymbol(sidc: string, label: string, size = 30): RenderedSymbol {
  const key = `${sidc}|${label}|${size}`
  const hit = cache.get(key)
  if (hit) return hit
  const sym = new ms.Symbol(sidc, { size, uniqueDesignation: label || undefined, fill: true, frame: true, outlineWidth: 3, outlineColor: 'rgba(255,255,255,0.85)' })
  const svg = sym.asSVG()
  const a = sym.getAnchor()
  const s = sym.getSize()
  const r: RenderedSymbol = { url: 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg), w: s.width, h: s.height, ax: a.x, ay: a.y }
  if (cache.size > 400) cache.clear()
  cache.set(key, r)
  return r
}
