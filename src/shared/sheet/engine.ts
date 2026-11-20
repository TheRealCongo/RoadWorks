import FormulaParser from 'fast-formula-parser'
import type { CellRef, RangeRef } from 'fast-formula-parser'

const FormulaError = FormulaParser.FormulaError

export interface CellFormat {
  kind: 'auto' | 'number' | 'percent' | 'currency' | 'date' | 'text'
  decimals?: number
  currency?: string
}

export interface SheetData {
  name: string
  rows: number
  cols: number
  /** A1 address -> the raw string the user typed. */
  cells: Record<string, string>
  formats: Record<string, CellFormat>
  colWidths: Record<number, number>
}

export type CellError = { error: string }
export type CellValue = number | string | boolean | null | CellError

export function isError(v: CellValue): v is CellError {
  return typeof v === 'object' && v !== null && 'error' in v
}

const LETTERS = /^[A-Za-z]+$/
const ADDRESS = /^\$?([A-Za-z]{1,3})\$?([1-9][0-9]*)$/

/** 0 -> 'A', 25 -> 'Z', 26 -> 'AA', 701 -> 'ZZ', 702 -> 'AAA'. */
export function colName(i: number): string {
  let n = Math.floor(i)
  let out = ''
  while (n >= 0) {
    out = String.fromCharCode(65 + (n % 26)) + out
    n = Math.floor(n / 26) - 1
  }
  return out
}

/** Inverse of colName; case-insensitive, -1 if invalid. */
export function colIndex(name: string): number {
  if (!LETTERS.test(name)) return -1
  let n = 0
  const upper = name.toUpperCase()
  for (let i = 0; i < upper.length; i++) {
    n = n * 26 + (upper.charCodeAt(i) - 64)
  }
  return n - 1
}

/** Zero-based: (0, 0) -> 'A1', (3, 1) -> 'B4'. */
export function addr(row: number, col: number): string {
  return `${colName(col)}${row + 1}`
}

/** Accepts '$B$4' too; zero-based. */
export function parseAddr(a: string): { row: number; col: number } | null {
  if (typeof a !== 'string') return null
  const m = ADDRESS.exec(a)
  if (!m) return null
  const col = colIndex(m[1])
  if (col < 0) return null
  return { row: Number(m[2]) - 1, col }
}

/** 'A1:C3' normalised so r0 <= r1, c0 <= c1; a single cell 'B2' is a 1x1 range. */
export function parseRange(r: string): { r0: number; c0: number; r1: number; c1: number } | null {
  if (typeof r !== 'string') return null
  const parts = r.split(':')
  if (parts.length === 1) {
    const p = parseAddr(parts[0].trim())
    return p ? { r0: p.row, c0: p.col, r1: p.row, c1: p.col } : null
  }
  if (parts.length !== 2) return null
  const a = parseAddr(parts[0].trim())
  const b = parseAddr(parts[1].trim())
  if (!a || !b) return null
  return {
    r0: Math.min(a.row, b.row),
    c0: Math.min(a.col, b.col),
    r1: Math.max(a.row, b.row),
    c1: Math.max(a.col, b.col)
  }
}

const NUMBER = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/
const PERCENT = /^([+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?)%$/
const BOOLEAN = /^(TRUE|FALSE)$/i

/** Raw user text -> literal value (formulas are handled by SheetEngine). */
export function literalValue(raw: string): CellValue {
  if (raw === '') return null
  const pct = PERCENT.exec(raw)
  if (pct) return Number(pct[1]) / 100
  if (NUMBER.test(raw)) return Number(raw)
  if (BOOLEAN.test(raw)) return raw.toUpperCase() === 'TRUE'
  return raw
}

function cellKey(sheetName: string, row: number, col: number): string {
  return `${sheetName}!${addr(row, col)}`
}

function rawAt(sheet: SheetData, row: number, col: number): string {
  const a = addr(row, col)
  const direct = sheet.cells[a]
  if (direct !== undefined) return direct
  for (const key of Object.keys(sheet.cells)) {
    const p = parseAddr(key)
    if (p && p.row === row && p.col === col) return sheet.cells[key]
  }
  return ''
}

function asError(e: unknown): CellError {
  if (e instanceof FormulaError) {
    const details = e.details
    if (details instanceof FormulaError) return { error: details.error }
    return { error: e.error }
  }
  return { error: '#ERROR!' }
}

function toCellValue(res: unknown): CellValue {
  if (res instanceof FormulaError) return { error: res.error }
  if (res === null || res === undefined) return null
  if (typeof res === 'number' || typeof res === 'string' || typeof res === 'boolean') return res
  return { error: '#ERROR!' }
}

function toParserValue(v: CellValue): unknown {
  if (isError(v)) return new FormulaError(v.error)
  return v
}

function fixedFormat(decimals: number): Intl.NumberFormat {
  return new Intl.NumberFormat('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals
  })
}

function autoFormat(n: number): string {
  if (Number.isInteger(n)) return String(n)
  return String(Number.parseFloat(n.toPrecision(10)))
}

/** Excel serial date -> 'YYYY-MM-DD', including the 1900 leap-year bug. */
function serialToDate(serial: number): string {
  const s = Math.floor(serial)
  if (s === 60) return '1900-02-29'
  const ms = s < 60
    ? Date.UTC(1899, 11, 31) + s * 86400000
    : Date.UTC(1899, 11, 30) + s * 86400000
  const d = new Date(ms)
  const y = d.getUTCFullYear()
  const m = String(d.getUTCMonth() + 1).padStart(2, '0')
  const day = String(d.getUTCDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

export function formatValue(v: CellValue, f?: CellFormat): string {
  if (isError(v)) return v.error
  if (v === null) return ''
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE'
  if (typeof v === 'string') return v
  const kind = f?.kind ?? 'auto'
  if (kind === 'text') return String(v)
  if (kind === 'number') return fixedFormat(f?.decimals ?? 2).format(v)
  if (kind === 'percent') return fixedFormat(f?.decimals ?? 0).format(v * 100) + '%'
  if (kind === 'currency') {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: f?.currency ?? 'USD',
      minimumFractionDigits: f?.decimals ?? 2,
      maximumFractionDigits: f?.decimals ?? 2
    }).format(v)
  }
  if (kind === 'date') return serialToDate(v)
  return autoFormat(v)
}

function csvField(text: string): string {
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

export function toCSV(sheet: SheetData, values: Map<string, CellValue>, rawFormulas = false): string {
  let maxRow = -1
  let maxCol = -1
  for (const key of Object.keys(sheet.cells)) {
    if (sheet.cells[key] === '') continue
    const p = parseAddr(key)
    if (!p) continue
    if (p.row > maxRow) maxRow = p.row
    if (p.col > maxCol) maxCol = p.col
  }
  if (maxRow < 0) return ''
  const lines: string[] = []
  for (let r = 0; r <= maxRow; r++) {
    const fields: string[] = []
    for (let c = 0; c <= maxCol; c++) {
      const a = addr(r, c)
      if (rawFormulas) {
        fields.push(csvField(rawAt(sheet, r, c)))
      } else {
        const v = values.get(a) ?? null
        fields.push(csvField(formatValue(v, sheet.formats[a])))
      }
    }
    lines.push(fields.join(','))
  }
  return lines.join('\r\n')
}

export function fromCSV(text: string, name: string): SheetData {
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let inQuotes = false
  let i = 0
  while (i < text.length) {
    const ch = text[i]
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"'
          i += 2
          continue
        }
        inQuotes = false
        i++
        continue
      }
      field += ch
      i++
      continue
    }
    if (ch === '"') {
      inQuotes = true
      i++
      continue
    }
    if (ch === ',') {
      row.push(field)
      field = ''
      i++
      continue
    }
    if (ch === '\r' || ch === '\n') {
      row.push(field)
      field = ''
      rows.push(row)
      row = []
      i += ch === '\r' && text[i + 1] === '\n' ? 2 : 1
      continue
    }
    field += ch
    i++
  }
  if (field !== '' || row.length > 0) {
    row.push(field)
    rows.push(row)
  }

  const dataCols = rows.reduce((m, r) => Math.max(m, r.length), 0)
  const cells: Record<string, string> = {}
  rows.forEach((r, ri) => {
    r.forEach((val, ci) => {
      if (val !== '') cells[addr(ri, ci)] = val
    })
  })

  return {
    name,
    rows: Math.max(rows.length, 20),
    cols: Math.max(dataCols, 8),
    cells,
    formats: {},
    colWidths: {}
  }
}

export class SheetEngine {
  private parser: FormulaParser
  private values = new Map<string, CellValue>()
  private visiting = new Set<string>()
  private stack: string[] = []
  private cycle = new Set<string>()
  private current: SheetData | null = null

  constructor(private getSheet: (name: string) => SheetData | undefined) {
    this.parser = new FormulaParser({
      onCell: (ref: CellRef) => this.onCell(ref),
      onRange: (ref: RangeRef) => this.onRange(ref)
    })
  }

  private reset(sheet: SheetData): void {
    this.values = new Map()
    this.visiting = new Set()
    this.stack = []
    this.cycle = new Set()
    this.current = sheet
  }

  private resolveSheet(name: string): SheetData | undefined {
    if (this.current && this.current.name === name) return this.current
    return this.getSheet(name)
  }

  /** Value for every non-empty cell in sheet.cells, keyed by canonical A1 address. */
  evaluate(sheet: SheetData): Map<string, CellValue> {
    this.reset(sheet)
    const out = new Map<string, CellValue>()
    for (const key of Object.keys(sheet.cells)) {
      const raw = sheet.cells[key]
      if (raw === '') continue
      const p = parseAddr(key)
      if (!p) continue
      out.set(addr(p.row, p.col), this.evalCell(sheet, p.row, p.col))
    }
    return out
  }

  valueAt(sheet: SheetData, address: string): CellValue {
    this.reset(sheet)
    const p = parseAddr(address)
    if (!p) return null
    return this.evalCell(sheet, p.row, p.col)
  }

  rangeValues(sheet: SheetData, range: string): CellValue[][] {
    const r = parseRange(range)
    if (!r) return []
    this.reset(sheet)
    const out: CellValue[][] = []
    for (let row = r.r0; row <= r.r1; row++) {
      const line: CellValue[] = []
      for (let col = r.c0; col <= r.c1; col++) {
        line.push(this.evalCell(sheet, row, col))
      }
      out.push(line)
    }
    return out
  }

  private evalCell(sheet: SheetData, row: number, col: number): CellValue {
    const key = cellKey(sheet.name, row, col)
    if (this.values.has(key)) return this.values.get(key) as CellValue
    if (this.visiting.has(key)) {
      const at = this.stack.indexOf(key)
      if (at >= 0) {
        for (let i = at; i < this.stack.length; i++) this.cycle.add(this.stack[i])
      } else {
        this.cycle.add(key)
      }
      return { error: '#CYCLE!' }
    }

    this.visiting.add(key)
    this.stack.push(key)
    let result: CellValue
    try {
      const raw = rawAt(sheet, row, col)
      if (raw === '') result = null
      else if (raw.startsWith('=')) result = this.evalFormula(sheet.name, raw, row, col)
      else result = literalValue(raw)
      if (this.cycle.has(key)) result = { error: '#CYCLE!' }
    } finally {
      this.visiting.delete(key)
      this.stack.pop()
    }

    this.values.set(key, result)
    return result
  }

  private evalFormula(sheetName: string, raw: string, row: number, col: number): CellValue {
    const prev = this.parser.position
    try {
      const res = this.parser.parse(raw.slice(1), { sheet: sheetName, row: row + 1, col: col + 1 })
      return toCellValue(res)
    } catch (e) {
      return asError(e)
    } finally {
      this.parser.position = prev
    }
  }

  private onCell(ref: CellRef): unknown {
    const sheetName = ref.sheet
    if (!sheetName) return null
    const sheet = this.resolveSheet(sheetName)
    if (!sheet) return toParserValue({ error: '#REF!' })
    const v = this.evalCell(sheet, ref.row - 1, ref.col - 1)
    return toParserValue(v)
  }

  private onRange(ref: RangeRef): unknown {
    const sheetName = ref.sheet
    if (!sheetName) return null
    const sheet = this.resolveSheet(sheetName)
    if (!sheet) return toParserValue({ error: '#REF!' })
    const rowFrom = ref.from.row ?? 1
    const rowTo = ref.to.row ?? sheet.rows
    const colFrom = ref.from.col ?? 1
    const colTo = ref.to.col ?? sheet.cols
    const out: unknown[][] = []
    for (let row = rowFrom; row <= rowTo; row++) {
      const line: unknown[] = []
      for (let col = colFrom; col <= colTo; col++) {
        line.push(toParserValue(this.evalCell(sheet, row - 1, col - 1)))
      }
      out.push(line)
    }
    return out
  }
}
