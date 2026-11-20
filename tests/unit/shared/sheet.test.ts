import { describe, it, expect } from 'vitest'
import {
  colName,
  colIndex,
  addr,
  parseAddr,
  parseRange,
  literalValue,
  isError,
  formatValue,
  toCSV,
  fromCSV,
  SheetEngine
} from '../../../src/shared/sheet/engine'
import type { SheetData } from '../../../src/shared/sheet/engine'

function makeSheet(name: string, cells: Record<string, string>, extra: Partial<SheetData> = {}): SheetData {
  return { name, rows: 500, cols: 52, cells, formats: {}, colWidths: {}, ...extra }
}

function engineFor(sheets: Record<string, SheetData>): SheetEngine {
  return new SheetEngine(name => sheets[name])
}

describe('addresses', () => {
  it('colName maps the documented values', () => {
    expect(colName(0)).toBe('A')
    expect(colName(25)).toBe('Z')
    expect(colName(26)).toBe('AA')
    expect(colName(701)).toBe('ZZ')
    expect(colName(702)).toBe('AAA')
  })

  it('colIndex is the inverse and is case-insensitive', () => {
    for (const i of [0, 1, 25, 26, 27, 51, 52, 700, 701, 702, 703, 18277]) {
      expect(colIndex(colName(i))).toBe(i)
    }
    expect(colIndex('a')).toBe(0)
    expect(colIndex('aa')).toBe(26)
    expect(colIndex('AAA')).toBe(702)
    expect(colIndex('')).toBe(-1)
    expect(colIndex('A1')).toBe(-1)
    expect(colIndex('$A')).toBe(-1)
    expect(colIndex('A B')).toBe(-1)
  })

  it('addr/parseAddr round trip and accept $ anchors', () => {
    expect(addr(0, 0)).toBe('A1')
    expect(addr(3, 1)).toBe('B4')
    expect(parseAddr('B4')).toEqual({ row: 3, col: 1 })
    expect(parseAddr('$B$4')).toEqual({ row: 3, col: 1 })
    expect(parseAddr('B$4')).toEqual({ row: 3, col: 1 })
    expect(parseAddr('$B4')).toEqual({ row: 3, col: 1 })
    expect(parseAddr('b4')).toEqual({ row: 3, col: 1 })
    expect(parseAddr('bad')).toBeNull()
    expect(parseAddr('A0')).toBeNull()
    expect(parseAddr('4B')).toBeNull()
  })

  it('parseRange normalises corners and handles single cells', () => {
    expect(parseRange('A1:C3')).toEqual({ r0: 0, c0: 0, r1: 2, c1: 2 })
    expect(parseRange('C3:A1')).toEqual({ r0: 0, c0: 0, r1: 2, c1: 2 })
    expect(parseRange('B2')).toEqual({ r0: 1, c0: 1, r1: 1, c1: 1 })
    expect(parseRange('$A$1:$B$2')).toEqual({ r0: 0, c0: 0, r1: 1, c1: 1 })
    expect(parseRange('nope')).toBeNull()
    expect(parseRange('A1:B2:C3')).toBeNull()
  })
})

describe('literalValue', () => {
  it('handles empty, numbers, booleans, percents and text', () => {
    expect(literalValue('')).toBeNull()
    expect(literalValue('42')).toBe(42)
    expect(literalValue('-3.5')).toBe(-3.5)
    expect(literalValue('1e3')).toBe(1000)
    expect(literalValue('.5')).toBe(0.5)
    expect(literalValue('1,234.5')).toBe('1,234.5')
    expect(literalValue('TRUE')).toBe(true)
    expect(literalValue('false')).toBe(false)
    expect(literalValue('12%')).toBe(0.12)
    expect(literalValue('-25%')).toBe(-0.25)
    expect(literalValue('hello')).toBe('hello')
  })

  it('isError recognises only cell errors', () => {
    expect(isError({ error: '#DIV/0!' })).toBe(true)
    expect(isError(null)).toBe(false)
    expect(isError(0)).toBe(false)
    expect(isError('x')).toBe(false)
    expect(isError(true)).toBe(false)
  })
})

describe('formatValue', () => {
  it('formats errors, null, booleans and text', () => {
    expect(formatValue({ error: '#DIV/0!' })).toBe('#DIV/0!')
    expect(formatValue(null)).toBe('')
    expect(formatValue(true)).toBe('TRUE')
    expect(formatValue(false)).toBe('FALSE')
    expect(formatValue('hi')).toBe('hi')
  })

  it('formats numbers, percents and currency', () => {
    expect(formatValue(1234.5, { kind: 'number' })).toBe('1,234.50')
    expect(formatValue(1234.5678, { kind: 'number', decimals: 1 })).toBe('1,234.6')
    expect(formatValue(0.1234, { kind: 'percent' })).toBe('12%')
    expect(formatValue(0.1234, { kind: 'percent', decimals: 1 })).toBe('12.3%')
    expect(formatValue(1234.5, { kind: 'currency' })).toBe('$1,234.50')
    expect(formatValue(1234.5, { kind: 'currency', currency: 'EUR' })).toBe('€1,234.50')
    expect(formatValue(12.5, { kind: 'text' })).toBe('12.5')
  })

  it('formats Excel serial dates, including the 1900 leap bug', () => {
    expect(formatValue(45000, { kind: 'date' })).toBe('2023-03-15')
    expect(formatValue(61, { kind: 'date' })).toBe('1900-03-01')
    expect(formatValue(60, { kind: 'date' })).toBe('1900-02-29')
    expect(formatValue(1, { kind: 'date' })).toBe('1900-01-01')
  })

  it('auto keeps integers and trims to 10 significant digits', () => {
    expect(formatValue(42)).toBe('42')
    expect(formatValue(42, { kind: 'auto' })).toBe('42')
    expect(formatValue(0.1 + 0.2, { kind: 'auto' })).toBe('0.3')
    expect(formatValue(1 / 3, { kind: 'auto' })).toBe('0.3333333333')
  })
})

describe('SheetEngine formulas', () => {
  it('evaluates arithmetic with operator precedence', () => {
    const engine = engineFor({})
    const s = makeSheet('S', { A1: '=1+2*3' })
    expect(engine.valueAt(s, 'A1')).toBe(7)
    expect(engine.evaluate(s).get('A1')).toBe(7)
  })

  it('SUM over a range with an empty cell', () => {
    const engine = engineFor({})
    const s = makeSheet('S', { A1: '10', A2: '20', A3: '', A4: '=SUM(A1:A3)' })
    expect(engine.valueAt(s, 'A4')).toBe(30)
  })

  it('AVERAGE, IF and CONCATENATE / &', () => {
    const engine = engineFor({})
    const s = makeSheet('S', {
      A1: '2',
      A2: '4',
      A3: '=AVERAGE(A1:A2)',
      A4: '=IF(A1>3,"big","small")',
      A5: '=CONCATENATE("a","b")',
      A6: '="x"&"y"'
    })
    expect(engine.valueAt(s, 'A3')).toBe(3)
    expect(engine.valueAt(s, 'A4')).toBe('small')
    expect(engine.valueAt(s, 'A5')).toBe('ab')
    expect(engine.valueAt(s, 'A6')).toBe('xy')
  })

  it('resolves cross-sheet references', () => {
    const budget = makeSheet('Budget', { B4: '99' })
    const main = makeSheet('Main', { A1: '=Budget!B4', A2: '=SUM(Budget!B4,1)' })
    const engine = engineFor({ Budget: budget, Main: main })
    expect(engine.valueAt(main, 'A1')).toBe(99)
    expect(engine.valueAt(main, 'A2')).toBe(100)
  })

  it("resolves quoted sheet names like 'My Sheet'!B4", () => {
    const other = makeSheet('My Sheet', { B4: '7' })
    const main = makeSheet('Main', { A1: "='My Sheet'!B4" })
    const engine = engineFor({ 'My Sheet': other, Main: main })
    expect(engine.valueAt(main, 'A1')).toBe(7)
  })

  it('unknown sheet becomes #REF!', () => {
    const engine = engineFor({})
    const s = makeSheet('S', { A1: '=Nope!B4' })
    const v = engine.valueAt(s, 'A1')
    expect(isError(v)).toBe(true)
    expect(v).toEqual({ error: '#REF!' })
  })

  it('division by zero becomes #DIV/0!', () => {
    const engine = engineFor({})
    const s = makeSheet('S', { A1: '=1/0' })
    expect(engine.valueAt(s, 'A1')).toEqual({ error: '#DIV/0!' })
  })

  it('unknown functions become #NAME?', () => {
    const engine = engineFor({})
    const s = makeSheet('S', { A1: '=FOO(1)' })
    expect(engine.valueAt(s, 'A1')).toEqual({ error: '#NAME?' })
  })

  it('detects two-cell and self cycles as #CYCLE!', () => {
    const engine = engineFor({})
    const two = makeSheet('S', { A1: '=B1', B1: '=A1' })
    const vals = engine.evaluate(two)
    expect(vals.get('A1')).toEqual({ error: '#CYCLE!' })
    expect(vals.get('B1')).toEqual({ error: '#CYCLE!' })

    const self = makeSheet('S', { C3: '=C3' })
    expect(engine.valueAt(self, 'C3')).toEqual({ error: '#CYCLE!' })
  })

  it('does not mark upstream dependencies as cycles', () => {
    const engine = engineFor({})
    const s = makeSheet('S', { A1: '1', B1: '=A1+1', C1: '=B1+1' })
    const vals = engine.evaluate(s)
    expect(vals.get('A1')).toBe(1)
    expect(vals.get('B1')).toBe(2)
    expect(vals.get('C1')).toBe(3)
  })

  it('evaluates a 500-cell chain quickly', () => {
    const cells: Record<string, string> = { A1: '1' }
    for (let i = 2; i <= 500; i++) cells['A' + i] = `=A${i - 1}+1`
    const engine = engineFor({})
    const s = makeSheet('S', cells)
    const t0 = performance.now()
    const vals = engine.evaluate(s)
    const elapsed = performance.now() - t0
    expect(vals.get('A500')).toBe(500)
    expect(elapsed).toBeLessThan(2000)
  })

  it('rangeValues returns a row-major 2D array with nulls for empties', () => {
    const engine = engineFor({})
    const s = makeSheet('S', { A1: '1', B1: '2', A2: '3', B2: '4' })
    expect(engine.rangeValues(s, 'A1:B2')).toEqual([[1, 2], [3, 4]])
    const sparse = makeSheet('S', { A1: '1' })
    expect(engine.rangeValues(sparse, 'A1:B2')).toEqual([[1, null], [null, null]])
  })
})

describe('CSV', () => {
  it('writes a rectangular grid with CRLF endings', () => {
    const engine = engineFor({})
    const s = makeSheet('S', { A1: 'a', B1: 'b', A2: 'c', B2: 'd' })
    expect(toCSV(s, engine.evaluate(s))).toBe('a,b\r\nc,d')
  })

  it('quotes fields containing commas, quotes and newlines', () => {
    const engine = engineFor({})
    const s = makeSheet('S', {
      A1: 'hello, world',
      B1: 'say "hi"',
      A2: 'line1\nline2',
      B2: 'plain'
    })
    const expected = '"hello, world","say ""hi"""\r\n"line1\nline2",plain'
    expect(toCSV(s, engine.evaluate(s))).toBe(expected)
  })

  it('rawFormulas writes the raw cell strings', () => {
    const engine = engineFor({})
    const s = makeSheet('S', { A1: '=1+2' })
    const vals = engine.evaluate(s)
    expect(toCSV(s, vals)).toBe('3')
    expect(toCSV(s, vals, true)).toBe('=1+2')
  })

  it('parses quoted fields with escaped quotes and embedded newlines', () => {
    const text = 'a,"b,c"\r\n"line1\nline2","he said ""hi"""'
    const parsed = fromCSV(text, 'Imported')
    expect(parsed.cells['A1']).toBe('a')
    expect(parsed.cells['B1']).toBe('b,c')
    expect(parsed.cells['A2']).toBe('line1\nline2')
    expect(parsed.cells['B2']).toBe('he said "hi"')
  })

  it('imposes minimum 20 rows and 8 cols and empty formats', () => {
    const parsed = fromCSV('x,y', 'Small')
    expect(parsed.name).toBe('Small')
    expect(parsed.rows).toBe(20)
    expect(parsed.cols).toBe(8)
    expect(parsed.formats).toEqual({})
    expect(parsed.colWidths).toEqual({})
  })

  it('uses the data size when it exceeds the minimums', () => {
    const many = Array.from({ length: 25 }, (_, i) => `r${i},${i}`).join('\n')
    const parsed = fromCSV(many, 'Big')
    expect(parsed.rows).toBe(25)
    expect(parsed.cols).toBe(8)
  })

  it('round trips text with CRLF and embedded newlines', () => {
    const engine = engineFor({})
    const text = 'a,"b,c"\r\n"line1\nline2","he said ""hi"""'
    const parsed = fromCSV(text, 'Imported')
    expect(toCSV(parsed, engine.evaluate(parsed))).toBe(text)
  })

  it('accepts bare LF line endings', () => {
    const parsed = fromCSV('x,y\n1,2', 'Lf')
    expect(parsed.cells['A1']).toBe('x')
    expect(parsed.cells['B1']).toBe('y')
    expect(parsed.cells['A2']).toBe('1')
    expect(parsed.cells['B2']).toBe('2')
  })
})
