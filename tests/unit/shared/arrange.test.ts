import { describe, it, expect } from 'vitest'
import { arrange, align, distribute, tidy, type ArrangeItem } from '../../../src/shared/arrange'

const itm = (id: string, x: number, y: number, extra: Partial<ArrangeItem> = {}): ArrangeItem => ({
  id,
  x,
  y,
  w: 100,
  h: 50,
  type: 'note',
  ...extra
})

const noEdges: { from: string; to: string }[] = []

describe('arrange: grid', () => {
  it('lays 6 equal items into 4 columns (ceil(sqrt(6*1.6)))', () => {
    const items = [0, 1, 2, 3, 4, 5].map((i) => itm('n' + i, i * 3, 0))
    const r = arrange(items, noEdges, { mode: 'grid' })
    const xs = new Set(items.map((i) => r.positions[i.id].x))
    expect(xs.size).toBe(4)
    const ys = new Set(items.map((i) => r.positions[i.id].y))
    expect(ys.size).toBe(2)
  })

  it('centres smaller items in their cells', () => {
    const items = [itm('a', 0, 0, { w: 100, h: 50 }), itm('b', 1000, 1000, { w: 40, h: 30 })]
    const r = arrange(items, noEdges, { mode: 'grid' })
    expect(r.positions.a).toEqual({ x: 0, y: 0 })
    // cell pitch is max w (100) + gap (24); b is centred in the second cell
    expect(r.positions.b).toEqual({ x: 154, y: 10 })
  })

  it('honours an explicit origin', () => {
    const items = [itm('a', 0, 0), itm('b', 500, 500)]
    const r = arrange(items, noEdges, { mode: 'grid', origin: { x: 50, y: 60 } })
    expect(r.positions.a).toEqual({ x: 50, y: 60 })
    expect(r.positions.b).toEqual({ x: 50 + 124, y: 60 })
  })

  it('keeps reading order by row then x', () => {
    const items = [
      itm('bottom', 0, 100),
      itm('top2', 50, 0),
      itm('top1', 0, 0)
    ]
    const r = arrange(items, noEdges, { mode: 'grid' })
    const sorted = items.map((i) => r.positions[i.id]).sort((a, b) => a.y - b.y || a.x - b.x)
    // 3 items -> ceil(sqrt(3 * 1.6)) = 3 columns: one row in reading order top1, top2, bottom.
    expect(sorted.map((p) => p.x)).toEqual([0, 124, 248])
    expect(sorted.map((p) => p.y)).toEqual([0, 0, 0])
    expect(r.positions.top1.x).toBe(0)
    expect(r.positions.top2.x).toBe(124)
    expect(r.positions.bottom.x).toBe(248)
  })
})

describe('arrange: row and column', () => {
  it('row places items on a single top-aligned line', () => {
    // b sits higher (y 50 vs 100, more than half a height apart), so it reads first.
    const items = [itm('b', 100, 50), itm('a', 0, 100)]
    const r = arrange(items, noEdges, { mode: 'row' })
    expect(r.positions.b.x).toBe(0)
    expect(r.positions.a.x).toBe(124)
    expect(r.positions.a.y).toBe(r.positions.b.y)
  })

  it('column places items on a single left-aligned line', () => {
    const items = [itm('b', 100, 100), itm('a', 0, 0)]
    const r = arrange(items, noEdges, { mode: 'column' })
    expect(r.positions.a.y).toBe(0)
    expect(r.positions.b.y).toBe(74)
    expect(r.positions.a.x).toBe(r.positions.b.x)
  })
})

describe('arrange: pack', () => {
  it('packs items into shelves sorted by height', () => {
    const items = [itm('c', 0, 0, { w: 50, h: 60 }), itm('a', 0, 0, { w: 50, h: 100 }), itm('b', 0, 0, { w: 50, h: 80 })]
    const r = arrange(items, noEdges, { mode: 'pack', origin: { x: 0, y: 0 } })
    expect(r.positions.a).toEqual({ x: 0, y: 0 })
    expect(r.positions.b).toEqual({ x: 74, y: 0 })
    expect(r.positions.c.y).toBeGreaterThan(r.positions.a.y)
  })

  it('is deterministic', () => {
    const items = [itm('a', 0, 0, { w: 40, h: 30 }), itm('b', 9, 9, { w: 90, h: 20 }), itm('c', 3, 3, { w: 10, h: 80 })]
    const r1 = arrange(items, noEdges, { mode: 'pack' })
    const r2 = arrange(items, noEdges, { mode: 'pack' })
    expect(r1).toEqual(r2)
  })
})

describe('arrange: flow', () => {
  it('LR chain increases x and keeps y about equal', () => {
    const items = [itm('a', 0, 0), itm('b', 0, 0), itm('c', 0, 0)]
    const edges = [{ from: 'a', to: 'b' }, { from: 'b', to: 'c' }]
    const r = arrange(items, edges, { mode: 'flow', direction: 'LR' })
    expect(r.positions.a.x).toBeLessThan(r.positions.b.x)
    expect(r.positions.b.x).toBeLessThan(r.positions.c.x)
    expect(Math.abs(r.positions.a.y - r.positions.b.y)).toBeLessThan(1)
    expect(Math.abs(r.positions.b.y - r.positions.c.y)).toBeLessThan(1)
  })

  it('TB chain increases y', () => {
    const items = [itm('a', 0, 0), itm('b', 0, 0), itm('c', 0, 0)]
    const edges = [{ from: 'a', to: 'b' }, { from: 'b', to: 'c' }]
    const r = arrange(items, edges, { mode: 'flow', direction: 'TB' })
    expect(r.positions.a.y).toBeLessThan(r.positions.b.y)
    expect(r.positions.b.y).toBeLessThan(r.positions.c.y)
  })

  it('handles a cycle without throwing', () => {
    const items = [itm('a', 0, 0), itm('b', 0, 0), itm('c', 0, 0)]
    const edges = [{ from: 'a', to: 'b' }, { from: 'b', to: 'c' }, { from: 'c', to: 'a' }]
    const r = arrange(items, edges, { mode: 'flow' })
    expect(Object.keys(r.positions)).toHaveLength(3)
  })

  it('grids unconnected items below the graph', () => {
    const items = [itm('a', 0, 0), itm('b', 0, 0), itm('c', 0, 0), itm('d', 0, 0)]
    const edges = [{ from: 'a', to: 'b' }]
    const r = arrange(items, edges, { mode: 'flow' })
    const graphBottom = Math.max(r.positions.a.y + 50, r.positions.b.y + 50)
    expect(r.positions.c.y).toBeGreaterThanOrEqual(graphBottom)
    expect(r.positions.d.y).toBeGreaterThanOrEqual(graphBottom)
  })

  it('falls back to a grid when there are no edges', () => {
    const items = [itm('a', 0, 0), itm('b', 200, 0)]
    const r = arrange(items, noEdges, { mode: 'flow' })
    expect(r.positions.a.y).toBe(r.positions.b.y)
    expect(r.positions.a.x).not.toBe(r.positions.b.x)
  })
})

describe('arrange: sort', () => {
  it('sorts by type alphabetically', () => {
    const items = [itm('z', 0, 0, { type: 'zebra' }), itm('a', 0, 0, { type: 'apple' })]
    const r = arrange(items, noEdges, { mode: 'sort', sortBy: 'type' })
    expect(r.positions.a.x).toBeLessThan(r.positions.z.x)
  })

  it('sorts by colour hue, uncoloured last', () => {
    const red = itm('red', 0, 0, { color: '#ff0000' })
    const blue = itm('blue', 0, 0, { color: '#0000ff' })
    const none = itm('none', 0, 0, {})
    const items = [none, red, blue]
    const r = arrange(items, noEdges, { mode: 'sort', sortBy: 'color' })
    // red hue 0, blue hue 240
    expect(r.positions.red.x).toBeLessThan(r.positions.blue.x)
    expect(r.positions.none.x).toBeGreaterThan(r.positions.blue.x)
  })

  it('sorts by first tag, untagged last', () => {
    const apple = itm('apple', 0, 0, { tags: ['apple'] })
    const banana = itm('banana', 0, 0, { tags: ['banana'] })
    const none = itm('none', 0, 0, {})
    const items = [none, banana, apple]
    const r = arrange(items, noEdges, { mode: 'sort', sortBy: 'tag' })
    expect(r.positions.apple.x).toBeLessThan(r.positions.banana.x)
    expect(r.positions.none.x).toBeGreaterThan(r.positions.banana.x)
  })

  it('sorts open before done', () => {
    const done = itm('done', 0, 0, { done: true })
    const open = itm('open', 0, 0, { done: false })
    const r = arrange([done, open], noEdges, { mode: 'sort', sortBy: 'status' })
    expect(r.positions.open.x).toBeLessThan(r.positions.done.x)
  })

  it('sorts by due date, none last', () => {
    const late = itm('late', 0, 0, { due: '2026-01-01' })
    const early = itm('early', 0, 0, { due: '2025-01-01' })
    const none = itm('none', 0, 0, {})
    const r = arrange([none, late, early], noEdges, { mode: 'sort', sortBy: 'due' })
    expect(r.positions.early.x).toBeLessThan(r.positions.late.x)
    expect(r.positions.none.x).toBeGreaterThan(r.positions.late.x)
  })

  it('sorts by priority, high first', () => {
    const low = itm('low', 0, 0, { priority: 0 })
    const high = itm('high', 0, 0, { priority: 3 })
    const r = arrange([low, high], noEdges, { mode: 'sort', sortBy: 'priority' })
    expect(r.positions.high.x).toBeLessThan(r.positions.low.x)
  })

  it('sorts titles case-insensitively with natural numbers', () => {
    const items = [itm('b10', 0, 0, { title: 'note 10' }), itm('b2', 0, 0, { title: 'Note 2' }), itm('a', 0, 0, { title: 'Apple' })]
    const r = arrange(items, noEdges, { mode: 'sort', sortBy: 'title' })
    expect(r.positions.a.x).toBeLessThan(r.positions.b2.x)
    expect(r.positions.b2.x).toBeLessThan(r.positions.b10.x)
  })

  it('groupFrames: status produces Open and Done frames whose rects contain items', () => {
    const open1 = itm('o1', 0, 0, { done: false })
    const open2 = itm('o2', 0, 0, { done: false })
    const done1 = itm('d1', 0, 0, { done: true })
    const done2 = itm('d2', 0, 0, { done: true })
    const r = arrange([open1, open2, done1, done2], noEdges, { mode: 'sort', sortBy: 'status', groupFrames: true })
    expect(r.groups).toHaveLength(2)
    const labels = r.groups!.map((g) => g.label)
    expect(labels).toContain('Open')
    expect(labels).toContain('Done')
    for (const g of r.groups!) {
      for (const id of g.ids) {
        const p = r.positions[id]
        expect(p.x).toBeGreaterThanOrEqual(g.rect.x)
        expect(p.y).toBeGreaterThanOrEqual(g.rect.y)
        expect(p.x + 100).toBeLessThanOrEqual(g.rect.x + g.rect.w)
        expect(p.y + 50).toBeLessThanOrEqual(g.rect.y + g.rect.h)
      }
    }
  })

  it('groupFrames: wraps after 4 groups to a new column', () => {
    const items = [1, 2, 3, 4, 5].map((n) => itm('t' + n, 0, 0, { type: 'type' + n }))
    const r = arrange(items, noEdges, { mode: 'sort', sortBy: 'type', groupFrames: true })
    expect(r.groups).toHaveLength(5)
    const fifth = r.groups![4]
    const first = r.groups![0]
    expect(fifth.rect.x).toBeGreaterThan(first.rect.x)
    expect(fifth.rect.y).toBe(first.rect.y)
  })
})

describe('arrange: shared rules', () => {
  it('returns empty positions for empty input', () => {
    expect(arrange([], noEdges, { mode: 'grid' })).toEqual({ positions: {} })
    expect(arrange([], noEdges, { mode: 'sort', sortBy: 'title', groupFrames: true })).toEqual({ positions: {}, groups: [] })
  })

  it('leaves a single item at the origin', () => {
    const r = arrange([itm('only', 300, 200)], noEdges, { mode: 'grid' })
    expect(r.positions.only).toEqual({ x: 300, y: 200 })
  })

  it('omits locked items from the layout', () => {
    const items = [itm('a', 0, 0), itm('b', 500, 0, { locked: true })]
    const r = arrange(items, noEdges, { mode: 'row' })
    expect(r.positions.b).toBeUndefined()
    expect(r.positions.a).toBeDefined()
  })

  it('is deterministic for the same input', () => {
    const items = [itm('a', 1, 2), itm('b', 30, 40, { w: 80, h: 90 }), itm('c', 5, 6, { w: 20, h: 10 })]
    const opts = { mode: 'sort' as const, sortBy: 'title' as const }
    expect(arrange(items, noEdges, opts)).toEqual(arrange(items, noEdges, opts))
  })
})

describe('align', () => {
  const items = () => [itm('a', 0, 0, { w: 100 }), itm('b', 50, 10, { w: 60 }), itm('c', 90, 20, { w: 40 })]
  it('aligns left', () => {
    const r = align(items(), 'left')
    expect(r.a.x).toBe(0)
    expect(r.b.x).toBe(0)
    expect(r.c.x).toBe(0)
  })
  it('aligns right', () => {
    const r = align(items(), 'right')
    expect(r.a.x).toBe(r.b.x + 60 - 100)
    expect(r.c.x).toBe(r.b.x + 60 - 40)
  })
  it('aligns top', () => {
    const r = align(items(), 'top')
    expect(r.a.y).toBe(0)
    expect(r.b.y).toBe(0)
    expect(r.c.y).toBe(0)
  })
  it('aligns bottom', () => {
    const r = align(items(), 'bottom')
    expect(r.a.y).toBe(r.b.y)
    expect(r.c.y).toBe(r.b.y)
  })
  it('aligns centre and middle to the shared centre', () => {
    const r = align(items(), 'center')
    expect(r.a.x + 50).toBe(r.b.x + 30)
    expect(r.b.x + 30).toBe(r.c.x + 20)
  })
  it('skips locked items', () => {
    const r = align([itm('a', 0, 0), itm('b', 50, 10, { locked: true })], 'left')
    expect(r.b).toBeUndefined()
    expect(r.a.x).toBe(0)
  })
})

describe('distribute', () => {
  it('equalises horizontal gaps between first and last', () => {
    const items = [itm('a', 0, 0, { w: 100 }), itm('b', 150, 0, { w: 100 }), itm('c', 500, 0, { w: 100 })]
    const r = distribute(items, 'h')
    expect(r.a.x).toBe(0)
    expect(r.b.x).toBe(250)
    expect(r.c.x).toBe(500)
  })
  it('equalises vertical gaps between first and last', () => {
    const items = [itm('a', 0, 0, { h: 50 }), itm('b', 0, 150, { h: 50 }), itm('c', 0, 400, { h: 50 })]
    const r = distribute(items, 'v')
    expect(r.a.y).toBe(0)
    expect(r.b.y).toBe(200)
    expect(r.c.y).toBe(400)
  })
  it('needs at least two movable items', () => {
    expect(distribute([itm('a', 0, 0)], 'h')).toEqual({})
    expect(distribute([itm('a', 0, 0), itm('b', 50, 0, { locked: true })], 'h')).toEqual({})
  })
})

describe('tidy', () => {
  it('snaps a near left edge to the most common value', () => {
    const a = itm('a', 0, 0)
    const b = itm('b', 8, 200)
    const r = tidy([a, b])
    expect(r.b).toEqual({ x: 0, y: 200 })
    expect(r.a).toBeUndefined()
  })
  it('leaves well-separated items alone', () => {
    const a = itm('a', 0, 0)
    const b = itm('b', 1000, 0)
    const c = itm('c', 2100, 0)
    expect(tidy([a, b, c])).toEqual({})
  })
  it('equalises near-equal gaps', () => {
    const a = itm('a', 0, 0)
    const b = itm('b', 300, 0)
    const c = itm('c', 590, 0)
    const r = tidy([a, b, c])
    expect(r.b).toEqual({ x: 295, y: 0 })
    expect(r.c).toBeUndefined()
  })
  it('ignores locked items', () => {
    const a = itm('a', 0, 0)
    const b = itm('b', 8, 200, { locked: true })
    expect(tidy([a, b])).toEqual({})
  })
  it('returns empty for empty input', () => {
    expect(tidy([])).toEqual({})
  })
})

describe('arrange: big selections (review focus 4)', () => {
  it('arranges 1,000 items in well under 200 ms', () => {
    const items = Array.from({ length: 1000 }, (_, i) => ({
      id: 'n' + i, x: (i * 37) % 3000, y: Math.floor(i / 40) * 90, w: 80 + (i % 5) * 20, h: 60 + (i % 3) * 30,
      type: i % 2 ? 'note' : 'sticky', tags: [['a', 'b', 'c'][i % 3]], title: 'Card ' + i, priority: i % 4
    }))
    for (const opts of [{ mode: 'grid' }, { mode: 'pack' }, { mode: 'sort', sortBy: 'title' }, { mode: 'sort', sortBy: 'tag', groupFrames: true }] as const) {
      const t = performance.now()
      const r = arrange(items, [], opts)
      expect(performance.now() - t).toBeLessThan(200)
      expect(Object.keys(r.positions)).toHaveLength(1000)
    }
  })
})
