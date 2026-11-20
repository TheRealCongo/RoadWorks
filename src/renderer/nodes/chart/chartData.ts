import type { ChartData as ChartJSData } from 'chart.js'
import type { CellValue } from '@shared/sheet/engine'
import { isError, colName } from '@shared/sheet/engine'

export type ChartKind = 'bar' | 'line' | 'pie' | 'doughnut' | 'scatter' | 'radar'

export interface Series {
  name: string
  values: (number | null)[]
}

export interface ChartTable {
  labels: string[]
  series: Series[]
}

function cellText(v: CellValue): string {
  if (v === null || v === undefined) return ''
  if (isError(v)) return v.error
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE'
  return String(v)
}

function toNumber(v: CellValue): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null
}

/**
 * Converts a rectangular block of evaluated cells into chart series.
 *
 * With `headers`, the first column (seriesIn 'cols') or first row (seriesIn 'rows')
 * holds labels/names and is not plotted; everything else is a data point. Without
 * headers every cell is data: labels are row numbers / column letters and series are
 * named by column letter / row number. Non-numeric cells become null (a gap).
 */
export function tableToSeries(values: CellValue[][], seriesIn: 'cols' | 'rows', headers: boolean): ChartTable {
  const rows = values.length
  const cols = rows > 0 ? values[0].length : 0
  const labels: string[] = []
  const series: Series[] = []

  if (seriesIn === 'cols') {
    const c0 = headers ? 1 : 0
    const r0 = headers ? 1 : 0
    for (let c = c0; c < cols; c++) {
      const name = headers ? cellText(values[0][c]) : colName(c)
      const vals: (number | null)[] = []
      for (let r = r0; r < rows; r++) vals.push(toNumber(values[r][c]))
      series.push({ name, values: vals })
    }
    for (let r = r0; r < rows; r++) labels.push(headers ? cellText(values[r][0]) : String(r + 1))
  } else {
    const r0 = headers ? 1 : 0
    const c0 = headers ? 1 : 0
    for (let r = r0; r < rows; r++) {
      const name = headers ? cellText(values[r][0]) : `Row ${r + 1}`
      const vals: (number | null)[] = []
      for (let c = c0; c < cols; c++) vals.push(toNumber(values[r][c]))
      series.push({ name, values: vals })
    }
    for (let c = c0; c < cols; c++) labels.push(headers ? cellText(values[0][c]) : colName(c))
  }

  return { labels, series }
}

/**
 * Builds the Chart.js config data. Every dataset gets its own copy of the values: Chart.js
 * patches push/pop/shift/splice/unshift onto the data array it is given and deletes them when
 * the chart is destroyed, and the store's arrays get frozen by Immer on the next board edit,
 * which would make that delete throw ("Cannot delete property 'push'") when the chart unmounts.
 */
export function buildChartData(kind: ChartKind, table: ChartTable, colors: string[]): ChartJSData<ChartKind> {
  const color = (i: number): string => colors[i % Math.max(colors.length, 1)] || '#888'
  if (kind === 'pie' || kind === 'doughnut') {
    const s = table.series[0]
    return {
      labels: [...table.labels],
      datasets: [
        {
          label: s?.name ?? '',
          data: (s?.values ?? []).map((v) => v ?? 0),
          backgroundColor: colors,
          borderColor: colors,
          borderWidth: 1
        }
      ]
    } as unknown as ChartJSData<ChartKind>
  }
  if (kind === 'scatter') {
    return {
      labels: [...table.labels],
      datasets: table.series.map((s, i) => ({
        label: s.name,
        data: s.values.map((v, idx) => ({ x: idx, y: v })).filter((p) => p.y !== null),
        backgroundColor: color(i),
        borderColor: color(i),
        pointRadius: 4
      }))
    } as unknown as ChartJSData<ChartKind>
  }
  return {
    labels: [...table.labels],
    datasets: table.series.map((s, i) => ({
      label: s.name,
      data: [...s.values],
      backgroundColor: kind === 'bar' ? color(i) : undefined,
      borderColor: color(i),
      borderWidth: kind === 'bar' ? 0 : 2,
      ...(kind === 'radar' ? { pointBackgroundColor: color(i), pointBorderColor: color(i) } : {})
    }))
  } as unknown as ChartJSData<ChartKind>
}
