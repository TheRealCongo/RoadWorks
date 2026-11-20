import { useMemo } from 'react'
import type { Board } from '@shared/model'
import { SheetEngine, type SheetData, type CellValue } from '@shared/sheet/engine'
import { useWorkspace } from '../../store/workspace'

function findSheet(board: Board | undefined, name: string): SheetData | undefined {
  if (!board) return undefined
  for (const n of board.nodes) {
    if (n.type === 'sheet' && (n.data as SheetData)?.name === name) return n.data as SheetData
  }
  return undefined
}

/** Evaluates `sheet`, resolving cross-sheet references against the sheet nodes of `boardId`. */
export function evaluateSheet(boards: Record<string, Board>, boardId: string, sheet: SheetData): Map<string, CellValue> {
  const board = boards[boardId]
  const engine = new SheetEngine((name) => findSheet(board, name))
  return engine.evaluate(sheet)
}

/**
 * A SheetEngine whose getSheet(name) returns the data of the sheet node named `name` on
 * `boardId`. Rebuilt only when that board's sheet nodes change.
 */
export function useSheetEngine(boardId: string): SheetEngine {
  const board = useWorkspace((s) => s.boards[boardId])
  const nodes = board?.nodes
  const sheetNodes = useMemo(() => (nodes ? nodes.filter((n) => n.type === 'sheet') : []), [nodes])
  return useMemo(
    () =>
      new SheetEngine((name) => {
        for (const n of sheetNodes) {
          if ((n.data as SheetData)?.name === name) return n.data as SheetData
        }
        return undefined
      }),
    [sheetNodes]
  )
}
