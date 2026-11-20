import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ChartColumn, Settings2, X, Plus } from 'lucide-react'
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  BarElement,
  PointElement,
  LineElement,
  ArcElement,
  RadialLinearScale,
  BarController,
  LineController,
  PieController,
  DoughnutController,
  ScatterController,
  RadarController,
  Tooltip,
  Legend,
  type ChartOptions
} from 'chart.js'
import { Chart } from 'react-chartjs-2'
import type { Board } from '@shared/model'
import type { SheetData } from '@shared/sheet/engine'
import { registerNode } from '../registry'
import { LiveInput } from '../../ui/LiveInput'
import type { NodeViewProps } from '../types'
import { useSheetEngine } from '../sheet/sheetEval'
import { useWorkspace } from '../../store/workspace'
import { buildChartData, tableToSeries, type ChartKind, type ChartTable } from './chartData'
import './style.css'

ChartJS.register(
  CategoryScale,
  LinearScale,
  BarElement,
  PointElement,
  LineElement,
  ArcElement,
  RadialLinearScale,
  BarController,
  LineController,
  PieController,
  DoughnutController,
  ScatterController,
  RadarController,
  Tooltip,
  Legend
)

interface ChartSource {
  nodeId: string
  range: string
  seriesIn: 'cols' | 'rows'
  headers: boolean
}

interface ChartSeries {
  name: string
  values: number[]
}

interface ChartNodeData {
  title: string
  kind: ChartKind
  source: ChartSource | null
  staticData: { labels: string[]; series: ChartSeries[] }
  stacked: boolean
}

const PALETTE_VARS = ['--pb-catData', '--pb-catTasks', '--pb-catMedia', '--pb-catGamedev', '--pb-accent', '--pb-catText']

function cssVar(name: string): string {
  if (typeof document === 'undefined') return ''
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim()
}

function palette(): string[] {
  return PALETTE_VARS.map(cssVar).filter(Boolean)
}

function computeTable(d: ChartNodeData, board: Board | undefined, engine: ReturnType<typeof useSheetEngine>): ChartTable {
  if (!d.source) {
    return {
      labels: d.staticData.labels,
      series: d.staticData.series.map((s) => ({ name: s.name, values: s.values as (number | null)[] }))
    }
  }
  const n = board?.nodes.find((x) => x.id === d.source!.nodeId)
  if (!n || n.type !== 'sheet') return { labels: [], series: [] }
  const raw = engine.rangeValues(n.data as SheetData, d.source.range)
  return tableToSeries(raw, d.source.seriesIn, d.source.headers)
}

function buildOptions(kind: ChartKind, stacked: boolean): ChartOptions<ChartKind> {
  const text = cssVar('--pb-text')
  const tick = cssVar('--pb-textDim')
  const grid = cssVar('--pb-border')
  const opts: Record<string, unknown> = {
    responsive: true,
    maintainAspectRatio: false,
    animation: false,
    plugins: {
      legend: { labels: { color: text } },
      tooltip: { enabled: true }
    }
  }
  if (kind === 'bar' || kind === 'line') {
    opts.scales = {
      x: { stacked, grid: { color: grid }, ticks: { color: tick } },
      y: { stacked, grid: { color: grid }, ticks: { color: tick } }
    }
  } else if (kind === 'radar') {
    opts.scales = {
      r: { grid: { color: grid }, angleLines: { color: grid }, pointLabels: { color: tick }, ticks: { color: tick } }
    }
  } else if (kind === 'scatter') {
    opts.scales = {
      x: { grid: { color: grid }, ticks: { color: tick } },
      y: { grid: { color: grid }, ticks: { color: tick } }
    }
  }
  return opts as unknown as ChartOptions<ChartKind>
}

function ChartSettings({
  data,
  anchor,
  board,
  update,
  onClose
}: {
  data: ChartNodeData
  anchor: DOMRect
  board: Board | undefined
  update: (fn: (d: ChartNodeData) => void, mergeKey?: string) => void
  onClose: () => void
}): JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const down = (e: MouseEvent): void => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose()
    }
    const key = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        onClose()
      }
    }
    window.addEventListener('mousedown', down, true)
    window.addEventListener('keydown', key, true)
    return () => {
      window.removeEventListener('mousedown', down, true)
      window.removeEventListener('keydown', key, true)
    }
  }, [onClose])

  const sheets = board ? board.nodes.filter((n) => n.type === 'sheet') : []
  const left = Math.min(anchor.left, window.innerWidth - 320)
  const top = anchor.bottom + 8 + 440 > window.innerHeight ? Math.max(8, anchor.top - 452) : anchor.bottom + 8

  return createPortal(
    <div className="pb-chart-pop" ref={ref} style={{ left, top }} onKeyDown={(e) => e.stopPropagation()}>
      <label className="pb-chart-field">
        <span>Title</span>
        <LiveInput value={data.title} placeholder="Untitled chart" onValue={(v) => update((d) => { d.title = v }, 'title')} />
      </label>
      <label className="pb-chart-field">
        <span>Kind</span>
        <select value={data.kind} onChange={(e) => update((d) => { d.kind = e.target.value as ChartKind })}>
          {(['bar', 'line', 'pie', 'doughnut', 'scatter', 'radar'] as ChartKind[]).map((k) => (
            <option key={k} value={k}>
              {k}
            </option>
          ))}
        </select>
      </label>
      <label className="pb-chart-field">
        <span>Source</span>
        <select
          value={data.source?.nodeId ?? ''}
          onChange={(e) => {
            const id = e.target.value
            update((d) => {
              if (!id) d.source = null
              else d.source = { nodeId: id, range: d.source?.range ?? 'A1', seriesIn: d.source?.seriesIn ?? 'cols', headers: d.source?.headers ?? true }
            })
          }}
        >
          <option value="">Typed data</option>
          {sheets.map((n) => {
            const name = (n.data as SheetData).name || n.id
            return (
              <option key={n.id} value={n.id}>
                {name}
              </option>
            )
          })}
        </select>
      </label>
      {data.source && (
        <>
          <label className="pb-chart-field">
            <span>Range</span>
            <LiveInput
              value={data.source.range}
              placeholder="A1:C10"
              onValue={(v) => update((d) => { if (d.source) d.source.range = v }, 'range')}
            />
          </label>
          <div className="pb-chart-row">
            <label className="pb-chart-field">
              <span>Series in</span>
              <select
                value={data.source.seriesIn}
                onChange={(e) => update((d) => { if (d.source) d.source.seriesIn = e.target.value as 'cols' | 'rows' })}
              >
                <option value="cols">Columns</option>
                <option value="rows">Rows</option>
              </select>
            </label>
            <label className="pb-chart-check">
              <input
                type="checkbox"
                checked={data.source.headers}
                onChange={(e) => update((d) => { if (d.source) d.source.headers = e.target.checked })}
              />
              First row/column are labels
            </label>
          </div>
        </>
      )}
      <label className="pb-chart-check">
        <input type="checkbox" checked={data.stacked} onChange={(e) => update((d) => { d.stacked = e.target.checked })} />
        Stacked (bar and line)
      </label>

      {!data.source && (
        <div className="pb-chart-table">
          <div className="pb-chart-table-head">
            <span className="pb-chart-table-corner">Label</span>
            {data.staticData.series.map((s, j) => (
              <span key={j} className="pb-chart-series-name">
                <LiveInput value={s.name} onValue={(v) => update((d) => { d.staticData.series[j].name = v }, 'sname:' + j)} />
                <button
                  className="pb-icon-btn"
                  title="Remove series"
                  onClick={() => update((d) => { d.staticData.series.splice(j, 1) })}
                >
                  <X size={12} />
                </button>
              </span>
            ))}
          </div>
          {data.staticData.labels.map((lab, i) => (
            <div key={i} className="pb-chart-table-row">
              <span className="pb-chart-table-label">
                <LiveInput value={lab} onValue={(v) => update((d) => { d.staticData.labels[i] = v }, 'label:' + i)} />
              </span>
              {data.staticData.series.map((s, j) => (
                <span key={j}>
                  <LiveInput
                    value={Number.isFinite(s.values[i]) ? String(s.values[i]) : ''}
                    onValue={(v) => {
                      const n = Number(v)
                      update((d) => { d.staticData.series[j].values[i] = Number.isFinite(n) ? n : 0 }, 'val:' + j + ':' + i)
                    }}
                  />
                </span>
              ))}
            </div>
          ))}
          <div className="pb-chart-table-foot">
            <button
              className="pb-btn small"
              onClick={() =>
                update((d) => {
                  d.staticData.labels.push('')
                  for (const s of d.staticData.series) s.values.push(0)
                })
              }
            >
              <Plus size={12} /> Add point
            </button>
            <button
              className="pb-btn small"
              onClick={() =>
                update((d) => {
                  d.staticData.series.push({ name: 'Series ' + (d.staticData.series.length + 1), values: d.staticData.labels.map(() => 0) })
                })
              }
            >
              <Plus size={12} /> Add series
            </button>
          </div>
        </div>
      )}
    </div>,
    document.body
  )
}

function ChartView({ node, boardId, selected, update }: NodeViewProps<ChartNodeData>): JSX.Element {
  const d = node.data
  const board = useWorkspace((s) => s.boards[boardId])
  const engine = useSheetEngine(boardId)
  const [anchor, setAnchor] = useState<DOMRect | null>(null)

  const colors = palette()
  const table = useMemo(() => computeTable(d, board, engine), [d, board, engine])
  const data = buildChartData(d.kind, table, colors)
  const options = buildOptions(d.kind, d.stacked)
  const empty = table.series.length === 0

  return (
    <div className="pb-chart">
      {d.title && <div className="pb-chart-title">{d.title}</div>}
      <div className="pb-chart-canvas">
        {empty ? (
          <div className="pb-chart-empty">Pick a spreadsheet and a range such as A1:C10</div>
        ) : (
          <Chart type={d.kind} data={data} options={options} />
        )}
      </div>
      {selected && (
        <button
          className="pb-icon-btn pb-chart-gear nodrag"
          title="Chart settings"
          onClick={(e) => setAnchor(e.currentTarget.getBoundingClientRect())}
        >
          <Settings2 size={14} />
        </button>
      )}
      {anchor && <ChartSettings data={d} anchor={anchor} board={board} update={update} onClose={() => setAnchor(null)} />}
    </div>
  )
}

registerNode<ChartNodeData>({
  type: 'chart',
  label: 'Chart',
  icon: ChartColumn,
  category: 'data',
  description: 'Bar, line, pie and other charts, live from a spreadsheet.',
  defaultSize: { w: 480, h: 320 },
  minSize: { w: 240, h: 160 },
  dataVersion: 1,
  editable: false,
  createData: () => ({
    title: '',
    kind: 'bar',
    source: null,
    staticData: { labels: ['Mon', 'Tue', 'Wed'], series: [{ name: 'Series 1', values: [3, 5, 2] }] },
    stacked: false
  }),
  Component: ChartView,
  toText: (d) => d.title || 'Chart'
})
