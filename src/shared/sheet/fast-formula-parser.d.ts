// Minimal ambient types for fast-formula-parser (the package ships no .d.ts).
declare module 'fast-formula-parser' {
  export interface CellRef {
    sheet?: string
    row: number
    col: number
    address?: string
  }

  export interface RangeRef {
    sheet?: string
    from: { row: number | null; col: number | null }
    to: { row: number | null; col: number | null }
  }

  export interface FormulaPosition {
    sheet?: string
    row: number
    col: number
  }

  export interface FormulaParserConfig {
    onCell?: (ref: CellRef) => unknown
    onRange?: (ref: RangeRef) => unknown
    onVariable?: (name: string, sheetName?: string, position?: FormulaPosition) => unknown
    functions?: Record<string, (...args: any[]) => unknown>
    functionsNeedContext?: Record<string, (...args: any[]) => unknown>
  }

  export class FormulaError extends Error {
    constructor(error: string, msg?: string, details?: unknown)
    readonly error: string
    readonly name: string
    details?: unknown
    static DIV0: FormulaError
    static NA: FormulaError
    static NAME: FormulaError
    static NULL: FormulaError
    static NUM: FormulaError
    static REF: FormulaError
    static VALUE: FormulaError
  }

  export default class FormulaParser {
    constructor(config?: FormulaParserConfig, isTest?: boolean)
    position?: FormulaPosition
    static FormulaError: typeof FormulaError
    static MAX_ROW: number
    static MAX_COLUMN: number
    parse(input: string, position?: FormulaPosition, allowReturnArray?: boolean): unknown
    parseAsync(input: string, position?: FormulaPosition, allowReturnArray?: boolean): Promise<unknown>
  }
}
