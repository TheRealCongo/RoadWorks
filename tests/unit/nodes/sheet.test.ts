import { describe, it, expect } from 'vitest'
import type { Board } from '../../../src/shared/model'
import { createBoard } from '../../../src/shared/model'
import type { SheetData } from '../../../src/shared/sheet/engine'
import { evaluateSheet } from '../../../src/renderer/nodes/sheet/sheetEval'

function sheet(name: string, cells: Record<string, string>): SheetData {
  return { name, rows: 50, cols: 12, cells, formats: {}, colWidths: {} }
}

function boardWith(...sheets: SheetData[]): Board {
  const b = createBoard('B', null)
  for (const s of sheets) {
    b.nodes.push({ id: 'n-' + s.name, type: 'sheet', x: 0, y: 0, w: 100, h: 100, z: 0, data: s, dataVersion: 1 })
  }
  return b
}

describe('evaluateSheet', () => {
  it('resolves cross-sheet references from the same board', () => {
    const budget = sheet('Budget', { B4: '99' })
    const main = sheet('Main', { A1: '=Budget!B4', A2: '=SUM(Budget!B4,1)' })
    const boards: Record<string, Board> = { b1: boardWith(budget, main) }
    const vals = evaluateSheet(boards, 'b1', main)
    expect(vals.get('A1')).toBe(99)
    expect(vals.get('A2')).toBe(100)
  })

  it('ignores same-named sheets on other boards', () => {
    const main = sheet('Main', { A1: '=Budget!B4' })
    const other = boardWith(sheet('Budget', { B4: '7' }))
    const boards: Record<string, Board> = { b1: boardWith(main), b2: other }
    const vals = evaluateSheet(boards, 'b1', main)
    expect(vals.get('A1')).toEqual({ error: '#REF!' })
  })

  it('returns an empty map for a board with no sheets', () => {
    const main = sheet('Main', { A1: '=1+1' })
    const boards: Record<string, Board> = { b1: createBoard('B', null) }
    expect([...evaluateSheet(boards, 'b1', main).entries()]).toEqual([['A1', 2]])
  })
})
