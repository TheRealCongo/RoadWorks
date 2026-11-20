import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Sheet, Rows3, Columns3, Upload, Download } from 'lucide-react'
import { registerNode } from '../registry'
import { LiveInput } from '../../ui/LiveInput'
import { confirmDialog } from '../../ui/dialogs'
import type { NodeViewProps } from '../types'
import { useSheetEngine } from './sheetEval'
import {
  addr,
  colName,
  formatValue,
  toCSV,
  fromCSV,
  isError,
  type SheetData,
  type CellFormat
} from '@shared/sheet/engine'
import './style.css'

const ROW_H = 24
const HEAD_H = 26
const ROWHEAD_W = 44
const DEFAULT_COL_W = 96
const OVERSCAN = 8

function clamp(n: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, n))
}

function decimalsFor(f: CellFormat | undefined): number {
  if (f?.decimals !== undefined) return f.decimals
  return f?.kind === 'percent' ? 0 : 2
}

function SheetPreview({ node, boardId }: NodeViewProps<SheetData>): JSX.Element {
  const d = node.data
  const engine = useSheetEngine(boardId)
  const values = useMemo(() => engine.evaluate(d), [engine, d])
  const rows = Math.min(d.rows, 8)
  const cols = Math.min(d.cols, 6)
  const cells: JSX.Element[] = []
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const a = addr(r, c)
      const v = values.get(a) ?? null
      cells.push(
        <div key={a} className={`pb-sheet-pcell ${isError(v) ? 'err' : ''}`}>
          {formatValue(v, d.formats[a])}
        </div>
      )
    }
  }
  return (
    <div className="pb-sheet">
      <div className="pb-sheet-head">
        <Sheet size={13} />
        <span>{d.name || 'Spreadsheet'}</span>
        <span className="pb-sheet-head-meta">
          {d.rows}×{d.cols}
        </span>
      </div>
      <div className="pb-sheet-preview" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
        {cells}
      </div>
    </div>
  )
}

function SheetEditor({ node, boardId, update }: NodeViewProps<SheetData>): JSX.Element {
  const d = node.data
  const engine = useSheetEngine(boardId)
  const values = useMemo(() => engine.evaluate(d), [engine, d])

  const [sel, setSel] = useState({ ar: 0, ac: 0, fr: 0, fc: 0 })
  const [scrollTop, setScrollTop] = useState(0)
  const [viewH, setViewH] = useState(0)
  const [resizeW, setResizeW] = useState<{ c: number; w: number } | null>(null)
  const resizeRef = useRef<{ c: number; w: number } | null>(null)
  const dragging = useRef(false)
  const editFocus = useRef(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const measure = (): void => setViewH(el.clientHeight)
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  useEffect(() => {
    const up = (): void => {
      dragging.current = false
    }
    window.addEventListener('mouseup', up)
    return () => window.removeEventListener('mouseup', up)
  }, [])

  const colIndexes = useMemo(() => Array.from({ length: d.cols }, (_, i) => i), [d.cols])

  const range = useMemo(() => {
    const { ar, ac, fr, fc } = sel
    return { r0: Math.min(ar, fr), c0: Math.min(ac, fc), r1: Math.max(ar, fr), c1: Math.max(ac, fc) }
  }, [sel])

  const activeAddr = addr(sel.fr, sel.fc)
  const curRaw = d.cells[activeAddr] ?? ''
  const anchorFmt = d.formats[activeAddr]
  const decDisabled = !anchorFmt || anchorFmt.kind === 'auto' || anchorFmt.kind === 'text' || anchorFmt.kind === 'date'

  const colW = (c: number): number => (resizeW?.c === c ? resizeW.w : d.colWidths[c] ?? DEFAULT_COL_W)
  const totalW = ROWHEAD_W + colIndexes.reduce((s, c) => s + colW(c), 0)
  const totalH = HEAD_H + d.rows * ROW_H
  const startRow = Math.max(0, Math.floor(scrollTop / ROW_H) - OVERSCAN)
  const endRow = Math.min(d.rows - 1, Math.ceil((scrollTop + viewH) / ROW_H) + OVERSCAN)
  const visibleRows: number[] = []
  for (let r = startRow; r <= endRow; r++) if (r >= 0) visibleRows.push(r)

  const focusGrid = (): void => scrollRef.current?.focus({ preventScroll: true })

  const moveSel = (dr: number, dc: number, extend: boolean): void => {
    setSel((s) => {
      const fr = clamp(s.fr + dr, 0, d.rows - 1)
      const fc = clamp(s.fc + dc, 0, d.cols - 1)
      return extend ? { ...s, fr, fc } : { ar: fr, ac: fc, fr, fc }
    })
  }

  const setFocus = (r: number, c: number, extend: boolean): void => {
    setSel((s) => (extend ? { ...s, fr: r, fc: c } : { ar: r, ac: c, fr: r, fc: c }))
  }

  const cellDisplay = (r: number, c: number): string => {
    const a = addr(r, c)
    return formatValue(values.get(a) ?? null, d.formats[a])
  }

  const clearRange = (): void => {
    const { r0, c0, r1, c1 } = range
    update((x) => {
      for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) delete x.cells[addr(r, c)]
    })
  }

  const copyRange = (): void => {
    const { r0, c0, r1, c1 } = range
    const lines: string[] = []
    for (let r = r0; r <= r1; r++) {
      const line: string[] = []
      for (let c = c0; c <= c1; c++) line.push(cellDisplay(r, c))
      lines.push(line.join('\t'))
    }
    void navigator.clipboard.writeText(lines.join('\n'))
  }

  useEffect(() => {
    if (!editFocus.current) return
    editFocus.current = false
    const el = inputRef.current
    if (el) {
      el.focus()
      el.setSelectionRange(el.value.length, el.value.length)
    }
  }, [curRaw])

  const onGridKeyDown = (e: React.KeyboardEvent): void => {
    if (e.key === 'Escape') return
    const k = e.key
    if (k === 'ArrowDown') {
      e.preventDefault()
      e.stopPropagation()
      moveSel(1, 0, e.shiftKey)
    } else if (k === 'ArrowUp') {
      e.preventDefault()
      e.stopPropagation()
      moveSel(-1, 0, e.shiftKey)
    } else if (k === 'ArrowRight') {
      e.preventDefault()
      e.stopPropagation()
      moveSel(0, 1, e.shiftKey)
    } else if (k === 'ArrowLeft') {
      e.preventDefault()
      e.stopPropagation()
      moveSel(0, -1, e.shiftKey)
    } else if (k === 'Enter') {
      e.preventDefault()
      e.stopPropagation()
      moveSel(1, 0, e.shiftKey)
    } else if (k === 'Tab') {
      e.preventDefault()
      e.stopPropagation()
      moveSel(0, e.shiftKey ? -1 : 1, false)
    } else if (k === 'Delete' || k === 'Backspace') {
      e.preventDefault()
      e.stopPropagation()
      clearRange()
    } else if ((e.ctrlKey || e.metaKey) && k.toLowerCase() === 'c') {
      e.stopPropagation()
      copyRange()
    } else if (!e.ctrlKey && !e.metaKey && !e.altKey && k.length === 1) {
      e.preventDefault()
      e.stopPropagation()
      const a = activeAddr
      editFocus.current = true
      update((x) => {
        x.cells[a] = k
      }, 'cell:' + a)
    }
  }

  const onPaste = (e: React.ClipboardEvent): void => {
    const text = e.clipboardData.getData('text')
    if (!text) return
    e.preventDefault()
    e.stopPropagation()
    const lines = text.replace(/\r\n?/g, '\n').split('\n')
    const { r0, c0 } = range
    update((x) => {
      lines.forEach((line, ri) => {
        const fields = line.split('\t')
        fields.forEach((val, ci) => {
          const r = r0 + ri
          const c = c0 + ci
          if (r >= x.rows || c >= x.cols) return
          const a = addr(r, c)
          if (val !== '') x.cells[a] = val
          else delete x.cells[a]
        })
      })
    })
  }

  const startResize = (c: number) => (e: React.MouseEvent): void => {
    e.preventDefault()
    e.stopPropagation()
    const startW = colW(c)
    resizeRef.current = { c, w: startW }
    setResizeW({ c, w: startW })
    const move = (ev: MouseEvent): void => {
      const w = Math.max(40, startW + ev.clientX - e.clientX)
      if (resizeRef.current) resizeRef.current.w = w
      setResizeW({ c, w })
    }
    const up = (): void => {
      window.removeEventListener('mousemove', move)
      window.removeEventListener('mouseup', up)
      const r = resizeRef.current
      resizeRef.current = null
      setResizeW(null)
      if (r) update((x) => { x.colWidths[r.c] = r.w }, 'colw:' + node.id)
    }
    window.addEventListener('mousemove', move)
    window.addEventListener('mouseup', up)
  }

  const onFormatChange = (e: React.ChangeEvent<HTMLSelectElement>): void => {
    const kind = e.target.value as CellFormat['kind']
    const { r0, c0, r1, c1 } = range
    update((x) => {
      for (let r = r0; r <= r1; r++) {
        for (let c = c0; c <= c1; c++) {
          const a = addr(r, c)
          if (kind === 'auto') delete x.formats[a]
          else {
            const f = x.formats[a]
            x.formats[a] = f?.decimals !== undefined ? { kind, decimals: f.decimals } : { kind }
          }
        }
      }
    })
  }

  const onDecimalsChange = (e: React.ChangeEvent<HTMLInputElement>): void => {
    const raw = e.target.value
    const n = raw === '' ? undefined : clamp(Math.round(Number(raw)), 0, 10)
    const { r0, c0, r1, c1 } = range
    update((x) => {
      for (let r = r0; r <= r1; r++) {
        for (let c = c0; c <= c1; c++) {
          const a = addr(r, c)
          const f = x.formats[a]
          if (f) f.decimals = n
          else x.formats[a] = { kind: 'number', decimals: n }
        }
      }
    })
  }

  const importCsv = async (): Promise<void> => {
    const files = await window.pb.app.pickFiles([{ name: 'CSV', extensions: ['csv'] }], false)
    if (!files || files.length === 0) return
    const text = await window.pb.file.readText(files[0])
    const parsed = fromCSV(text, d.name || 'Sheet1')
    const ok = await confirmDialog('Replace this sheet?', {
      okLabel: 'Replace',
      danger: true,
      body: `This replaces the ${d.rows}×${d.cols} contents of “${d.name || 'Sheet1'}” with ${parsed.rows} rows and ${parsed.cols} columns from the CSV. You can undo with Ctrl+Z.`
    })
    if (!ok) return
    update((x) => {
      x.rows = parsed.rows
      x.cols = parsed.cols
      x.cells = parsed.cells
      x.formats = parsed.formats
      x.colWidths = parsed.colWidths
    })
  }

  const exportCsv = async (): Promise<void> => {
    const name = d.name || 'Sheet1'
    const path = await window.pb.app.saveDialog(name + '.csv', [{ name: 'CSV', extensions: ['csv'] }])
    if (!path) return
    await window.pb.file.writeText(path, toCSV(d, values))
  }

  return (
    <div className="pb-sheet-editor" onKeyDown={(e) => { if (e.key !== 'Escape') e.stopPropagation() }}>
      <div className="pb-sheet-toolbar">
        <button className="pb-btn small" onClick={() => update((x) => { x.rows += 10 })}>
          <Rows3 size={13} /> Add 10 rows
        </button>
        <button className="pb-btn small" onClick={() => update((x) => { x.cols += 1 })}>
          <Columns3 size={13} /> Add column
        </button>
        <label className="pb-sheet-flabel">
          Format
          <select value={anchorFmt?.kind ?? 'auto'} onChange={onFormatChange}>
            <option value="auto">Auto</option>
            <option value="number">Number</option>
            <option value="percent">Percent</option>
            <option value="currency">Currency</option>
            <option value="date">Date</option>
            <option value="text">Text</option>
          </select>
        </label>
        <input
          className="pb-sheet-dec"
          type="number"
          min={0}
          max={10}
          title="Decimals"
          disabled={decDisabled}
          value={decimalsFor(anchorFmt)}
          onChange={onDecimalsChange}
        />
        <span className="pb-sheet-spacer" />
        <button className="pb-btn small" onClick={() => void importCsv()}>
          <Upload size={13} /> Import CSV
        </button>
        <button className="pb-btn small" onClick={() => void exportCsv()}>
          <Download size={13} /> Export CSV
        </button>
      </div>
      <div className="pb-sheet-formula">
        <span className="pb-sheet-addr">{activeAddr}</span>
        <LiveInput
          ref={inputRef}
          className="pb-sheet-input"
          value={curRaw}
          placeholder="Enter a value or formula"
          onValue={(v) =>
            update((x) => {
              const a = activeAddr
              if (v) x.cells[a] = v
              else delete x.cells[a]
            }, 'cell:' + activeAddr)
          }
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              e.stopPropagation()
              inputRef.current?.blur()
              moveSel(1, 0, false)
              focusGrid()
            } else if (e.key === 'Tab') {
              e.preventDefault()
              e.stopPropagation()
              inputRef.current?.blur()
              moveSel(0, e.shiftKey ? -1 : 1, false)
              focusGrid()
            } else if (e.key === 'Escape') {
              e.stopPropagation()
              inputRef.current?.blur()
              focusGrid()
            }
          }}
        />
      </div>
      <div
        className="pb-sheet-scroll"
        ref={scrollRef}
        tabIndex={0}
        onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
        onKeyDown={onGridKeyDown}
        onPaste={onPaste}
      >
        <div className="pb-sheet-canvas" style={{ width: totalW, height: totalH }}>
          <div className="pb-sheet-headrow" style={{ width: totalW }}>
            <div className="pb-sheet-corner" style={{ width: ROWHEAD_W }} />
            {colIndexes.map((c) => (
              <div key={'h' + c} className="pb-sheet-colhead" style={{ width: colW(c) }}>
                <span>{colName(c)}</span>
                <span className="pb-sheet-colresize" onMouseDown={startResize(c)} />
              </div>
            ))}
          </div>
          {visibleRows.map((r) => (
            <div key={r} className="pb-sheet-row" style={{ top: HEAD_H + r * ROW_H, width: totalW }}>
              <div className={`pb-sheet-rowhead ${r === sel.fr ? 'active' : ''}`} style={{ width: ROWHEAD_W }}>
                {r + 1}
              </div>
              {colIndexes.map((c) => {
                const a = addr(r, c)
                const v = values.get(a) ?? null
                const inRange = r >= range.r0 && r <= range.r1 && c >= range.c0 && c <= range.c1
                const active = r === sel.fr && c === sel.fc
                const cls = ['pb-sheet-cell', inRange ? 'sel' : '', active ? 'active' : '', isError(v) ? 'err' : '']
                  .filter(Boolean)
                  .join(' ')
                return (
                  <div
                    key={a}
                    className={cls}
                    style={{ width: colW(c) }}
                    onMouseDown={(e) => {
                      if (e.button !== 0) return
                      dragging.current = true
                      focusGrid()
                      setFocus(r, c, e.shiftKey)
                    }}
                    onMouseOver={() => {
                      if (dragging.current) setFocus(r, c, true)
                    }}
                    onDoubleClick={() => {
                      const el = inputRef.current
                      if (el) {
                        el.focus()
                        el.setSelectionRange(el.value.length, el.value.length)
                      }
                    }}
                  >
                    {formatValue(v, d.formats[a])}
                  </div>
                )
              })}
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

registerNode<SheetData>({
  type: 'sheet',
  label: 'Spreadsheet',
  icon: Sheet,
  category: 'data',
  description: 'A grid with Excel-style formulas.',
  defaultSize: { w: 640, h: 360 },
  minSize: { w: 300, h: 180 },
  dataVersion: 1,
  editable: false,
  heavy: true,
  createData: () => ({ name: 'Sheet1', rows: 50, cols: 12, cells: {}, formats: {}, colWidths: {} }),
  Component: SheetPreview,
  FocusEditor: SheetEditor,
  toText: (d) => [d.name || 'Spreadsheet', `${d.rows}×${d.cols}`].join('\n')
})
