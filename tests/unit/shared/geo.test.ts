import { describe, it, expect } from 'vitest'
import {
  pxToM,
  mToPx,
  gridRef,
  parseGridRef,
  distance,
  bearingDeg,
  degToMils,
  formatDistance,
  formatBearing,
  pathLength,
  polygonArea,
  formatArea,
  type MapCalib
} from '../../../src/shared/map/geo'

const BL: MapCalib = { widthM: 2000, heightM: 1000, origin: 'bl' }
const TL: MapCalib = { widthM: 2000, heightM: 1000, origin: 'tl' }

describe('pxToM', () => {
  it('maps a pixel to easting/northing for a bottom-left origin', () => {
    expect(pxToM({ x: 250, y: 100 }, 1000, 500, BL)).toEqual({ e: 500, n: 800 })
  })

  it('maps a pixel to easting/northing for a top-left origin', () => {
    expect(pxToM({ x: 250, y: 100 }, 1000, 500, TL)).toEqual({ e: 500, n: 200 })
  })
})

describe('mToPx', () => {
  it('is the exact inverse of pxToM for a bottom-left origin', () => {
    const p = { x: 333, y: 222 }
    const m = pxToM(p, 800, 600, BL)
    const back = mToPx(m, 800, 600, BL)
    expect(back.x).toBeCloseTo(p.x, 9)
    expect(back.y).toBeCloseTo(p.y, 9)
  })

  it('is the exact inverse of pxToM for a top-left origin', () => {
    const p = { x: 333, y: 222 }
    const m = pxToM(p, 800, 600, TL)
    const back = mToPx(m, 800, 600, TL)
    expect(back.x).toBeCloseTo(p.x, 9)
    expect(back.y).toBeCloseTo(p.y, 9)
  })

  it('places a bottom-left northing at the bottom of the image', () => {
    expect(mToPx({ e: 0, n: 0 }, 1000, 500, BL)).toEqual({ x: 0, y: 500 })
    expect(mToPx({ e: 2000, n: 1000 }, 1000, 500, BL)).toEqual({ x: 1000, y: 0 })
  })
})

describe('gridRef', () => {
  it('produces 1 km, 100 m, 10 m and 1 m truncated references', () => {
    expect(gridRef(4712, 8235, 4)).toBe('04 08')
    expect(gridRef(4712, 8235, 6)).toBe('047 082')
    expect(gridRef(4712, 8235, 8)).toBe('0471 0823')
    expect(gridRef(4712, 8235, 10)).toBe('04712 08235')
  })

  it('truncates rather than rounds', () => {
    expect(gridRef(12799.9, 50, 6)).toBe('127 000')
  })

  it('takes values modulo 100000 m and clamps negatives to zero', () => {
    expect(gridRef(104712, 108235, 6)).toBe('047 082')
    expect(gridRef(-100, -100, 6)).toBe('000 000')
  })
})

describe('parseGridRef', () => {
  it('parses spaced and compact references to the south-west corner', () => {
    expect(parseGridRef('047 082')).toEqual({ e: 4700, n: 8200 })
    expect(parseGridRef('047082')).toEqual({ e: 4700, n: 8200 })
    expect(parseGridRef('0471 0823')).toEqual({ e: 4710, n: 8230 })
    expect(parseGridRef('04712 08235')).toEqual({ e: 4712, n: 8235 })
    expect(parseGridRef('04 08')).toEqual({ e: 4000, n: 8000 })
  })

  it('rejects malformed references', () => {
    expect(parseGridRef('123')).toBeNull()
    expect(parseGridRef('04708')).toBeNull()
    expect(parseGridRef('abcd')).toBeNull()
    expect(parseGridRef('')).toBeNull()
    expect(parseGridRef('047 082 000')).toBeNull()
  })
})

describe('distance', () => {
  it('measures a 3-4-5 triangle', () => {
    expect(distance({ e: 0, n: 0 }, { e: 3, n: 4 })).toBe(5)
  })
})

describe('bearingDeg', () => {
  const o = { e: 0, n: 0 }
  it('uses grid north and increases clockwise', () => {
    expect(bearingDeg(o, { e: 0, n: 100 })).toBe(0)
    expect(bearingDeg(o, { e: 100, n: 0 })).toBe(90)
    expect(bearingDeg(o, { e: 0, n: -100 })).toBe(180)
    expect(bearingDeg(o, { e: -100, n: 0 })).toBe(270)
  })

  it('reports diagonals', () => {
    expect(bearingDeg(o, { e: 100, n: 100 })).toBeCloseTo(45, 9)
    expect(bearingDeg(o, { e: 100, n: -100 })).toBeCloseTo(135, 9)
  })
})

describe('degToMils', () => {
  it('maps a full circle to 6400 mils', () => {
    expect(degToMils(90)).toBe(1600)
    expect(degToMils(45)).toBe(800)
    expect(degToMils(360)).toBe(6400)
  })
})

describe('formatDistance', () => {
  it('formats metres below 1 km', () => {
    expect(formatDistance(850)).toBe('850 m')
    expect(formatDistance(999)).toBe('999 m')
  })

  it('formats kilometres with trimmed trailing zeros', () => {
    expect(formatDistance(1250)).toBe('1.25 km')
    expect(formatDistance(1500)).toBe('1.5 km')
    expect(formatDistance(2000)).toBe('2 km')
    expect(formatDistance(1000)).toBe('1 km')
  })
})

describe('formatBearing', () => {
  it('formats degrees and NATO mils', () => {
    expect(formatBearing(45)).toBe('045° / 0800 mils')
    expect(formatBearing(90)).toBe('090° / 1600 mils')
    expect(formatBearing(0)).toBe('000° / 0000 mils')
  })

  it('wraps 6400 mils back to 0000', () => {
    expect(formatBearing(359.99)).toBe('000° / 0000 mils')
  })
})

describe('pathLength', () => {
  it('sums segment lengths', () => {
    expect(pathLength([{ e: 0, n: 0 }, { e: 3, n: 4 }, { e: 3, n: 10 }])).toBe(11)
    expect(pathLength([])).toBe(0)
    expect(pathLength([{ e: 5, n: 5 }])).toBe(0)
  })
})

describe('polygonArea', () => {
  it('computes the shoelace area of a 100 m square', () => {
    const square = [
      { e: 0, n: 0 },
      { e: 100, n: 0 },
      { e: 100, n: 100 },
      { e: 0, n: 100 }
    ]
    expect(polygonArea(square)).toBe(10000)
  })

  it('is order independent and zero for degenerate polygons', () => {
    expect(
      polygonArea([
        { e: 0, n: 0 },
        { e: 0, n: 100 },
        { e: 100, n: 100 },
        { e: 100, n: 0 }
      ])
    ).toBe(10000)
    expect(polygonArea([{ e: 0, n: 0 }, { e: 1, n: 1 }])).toBe(0)
  })
})

describe('formatArea', () => {
  it('formats square metres with en-US separators', () => {
    expect(formatArea(45000)).toBe('45,000 m²')
    expect(formatArea(10000)).toBe('10,000 m²')
  })

  it('formats square kilometres with trimmed trailing zeros', () => {
    expect(formatArea(2350000)).toBe('2.35 km²')
    expect(formatArea(2000000)).toBe('2 km²')
  })
})
