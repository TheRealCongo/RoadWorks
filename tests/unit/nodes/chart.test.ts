import { describe, it, expect } from 'vitest'
import { produce } from 'immer'
import { listenArrayEvents, unlistenArrayEvents } from 'chart.js/helpers'
import { buildChartData, tableToSeries, type ChartTable } from '../../../src/renderer/nodes/chart/chartData'
import type { CellValue } from '../../../src/shared/sheet/engine'

const err = (e: string): CellValue => ({ error: e })

describe('tableToSeries', () => {
  it('treats each column as a series when headers mark the first row/column', () => {
    const t = tableToSeries(
      [
        ['', 'Q1', 'Q2'],
        ['Jan', 10, 12],
        ['Feb', 8, 15],
        ['Mar', 9, 11]
      ],
      'cols',
      true
    )
    expect(t.labels).toEqual(['Jan', 'Feb', 'Mar'])
    expect(t.series).toEqual([
      { name: 'Q1', values: [10, 8, 9] },
      { name: 'Q2', values: [12, 15, 11] }
    ])
  })

  it('treats each row as a series when seriesIn is rows', () => {
    const t = tableToSeries(
      [
        ['', 'Jan', 'Feb', 'Mar'],
        ['Q1', 10, 8, 9],
        ['Q2', 12, 15, 11]
      ],
      'rows',
      true
    )
    expect(t.labels).toEqual(['Jan', 'Feb', 'Mar'])
    expect(t.series).toEqual([
      { name: 'Q1', values: [10, 8, 9] },
      { name: 'Q2', values: [12, 15, 11] }
    ])
  })

  it('maps non-numeric cells to null', () => {
    const t = tableToSeries(
      [
        ['', 'A'],
        ['x', 1],
        ['y', 'nope'],
        ['z', err('#DIV/0!')],
        ['w', true]
      ],
      'cols',
      true
    )
    expect(t.labels).toEqual(['x', 'y', 'z', 'w'])
    expect(t.series[0].values).toEqual([1, null, null, null])
  })

  it('treats every cell as data without headers, naming columns by letter', () => {
    const t = tableToSeries(
      [
        [1, 2],
        [3, 4]
      ],
      'cols',
      false
    )
    expect(t.labels).toEqual(['1', '2'])
    expect(t.series).toEqual([
      { name: 'A', values: [1, 3] },
      { name: 'B', values: [2, 4] }
    ])
  })

  it('names row series by number without headers', () => {
    const t = tableToSeries(
      [
        [1, 2],
        [3, 4]
      ],
      'rows',
      false
    )
    expect(t.labels).toEqual(['A', 'B'])
    expect(t.series).toEqual([
      { name: 'Row 1', values: [1, 2] },
      { name: 'Row 2', values: [3, 4] }
    ])
  })

  it('handles empty and ragged input', () => {
    expect(tableToSeries([], 'cols', true)).toEqual({ labels: [], series: [] })
    const t = tableToSeries([[1, 2], [3]], 'cols', false)
    expect(t.series[0].values).toEqual([1, 3])
    expect(t.series[1].values).toEqual([2, null])
  })
})

describe('buildChartData', () => {
  // Chart.js patches push/pop/shift/splice/unshift onto every dataset's data array and deletes
  // them again when the chart is destroyed. Immer's autoFreeze freezes a board's arrays on the
  // next edit, which makes those patched methods non-deletable: destroying the chart (zooming
  // out below the detail level unmounts it) then threw "Cannot delete property 'push'".
  it('never hands Chart.js the arrays owned by the board store', () => {
    for (const kind of ['bar', 'line', 'radar', 'pie', 'doughnut', 'scatter'] as const) {
      // A freshly loaded board is not frozen yet, exactly like the real store before the first edit.
      const node = { title: '', staticData: { labels: ['Mon', 'Tue'], series: [{ name: 'S', values: [3, 5] }] } }
      const table: ChartTable = {
        labels: node.staticData.labels,
        series: node.staticData.series.map((s) => ({ name: s.name, values: s.values }))
      }
      const data = buildChartData(kind, table, ['#123456'])
      const listener = {}
      for (const ds of data.datasets) listenArrayEvents(ds.data as unknown[], listener)
      produce(node, (d) => { d.title = 'edited' })
      expect(() => { for (const ds of data.datasets) unlistenArrayEvents(ds.data as unknown[], listener) }, kind).not.toThrow()
      for (const ds of data.datasets) expect(Object.isFrozen(ds.data), kind).toBe(false)
    }
  })
})
