import { test, expect } from '@playwright/test'
import { launch, createWorkspace, workspaceDir } from './helpers'

/** Builds a realistic board and saves screenshots of the main editors for visual review. */
test('visual tour of the editors', async () => {
  const { app, page } = await launch()
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await createWorkspace(page, workspaceDir(), 'Ops')
  await page.evaluate(() => {
    const pb = (window as any).__planboard
    const s = pb.workspace.getState()
    const id = s.currentBoardId
    const add = (n: any) => s.change(id, (b: any) => { b.nodes.push({ z: 1, dataVersion: 1, ...n }) })
    add({ id: 'map000000001', type: 'map', x: 0, y: 0, w: 560, h: 560, data: {
      title: 'OP IRON VEIL', asset: null, natural: { w: 3200, h: 3200 }, calib: { widthM: 12800, heightM: 12800, origin: 'bl' }, preset: 'everon', gridDigits: 6, showGrid: true,
      layers: [{ id: 'friendly', name: 'Friendly', visible: true, locked: false }, { id: 'enemy', name: 'Enemy', visible: true, locked: false }, { id: 'control', name: 'Control measures', visible: true, locked: false }],
      items: [
        { id: 'a1', layer: 'friendly', kind: 'symbol', x: 900, y: 2400, sidc: 'SFGPUCI----D---', label: '1-1', size: 30 },
        { id: 'a2', layer: 'friendly', kind: 'symbol', x: 1100, y: 2500, sidc: 'SFGPUCIZ---D---', label: '1-2', size: 30 },
        { id: 'e1', layer: 'enemy', kind: 'symbol', x: 2100, y: 1200, sidc: 'SHGPUCA----E---', label: '', size: 30 },
        { id: 'l1', layer: 'control', kind: 'line', style: 'route', points: [[950, 2350], [1400, 1900], [1900, 1500]], label: 'ROUTE GOLD', color: '#2f6fe0' },
        { id: 'l2', layer: 'control', kind: 'line', style: 'phase', points: [[600, 1800], [2800, 1700]], label: 'BRAVO', color: '#111111' },
        { id: 'o1', layer: 'control', kind: 'area', style: 'objective', points: [[1950, 1050], [2350, 1000], [2400, 1350], [2000, 1400]], label: 'IRON', color: '#d8312a' },
        { id: 'r1', layer: 'control', kind: 'ring', x: 900, y: 2400, radiusM: 1200, label: 'Mortar', color: '#d8312a' }
      ] } })
    add({ id: 'gbx000000001', type: 'greybox', x: 620, y: 0, w: 420, h: 320, data: { title: 'Checkpoint blockout', snap: 0.5, showFigure: true, objects: [
      { id: 'g1', name: 'Floor', prim: 'plane', pos: [0, 0, 0], rot: [0, 0, 0], size: [16, 0.1, 12], color: '#6b7480' },
      { id: 'g2', name: 'Wall N', prim: 'box', pos: [0, 0, -6], rot: [0, 0, 0], size: [16, 3, 0.4], color: '#9aa3ad' },
      { id: 'g3', name: 'Ramp', prim: 'wedge', pos: [5, 0, 2], rot: [0, 0, 0], size: [2, 1.5, 4], color: '#d9a441' },
      { id: 'g4', name: 'Stairs', prim: 'stairs', pos: [-5, 0, 2], rot: [0, 90, 0], size: [1.5, 2.5, 4], color: '#c9cdd2', steps: 10 },
      { id: 'g5', name: 'Tower', prim: 'cylinder', pos: [-6, 0, -4], rot: [0, 0, 0], size: [2, 6, 2], color: '#4f8fba' }
    ] } })
    add({ id: 'kan000000001', type: 'kanban', x: 620, y: 360, w: 760, h: 420, data: { title: 'Release 2.1', columns: [
      { id: 'c1', title: 'To do', doneColumn: false, cards: [{ id: 'k1', text: 'Locker persistence on server restart', done: false, priority: 3, tags: ['release'] }, { id: 'k2', text: 'Arsenal UI clipping', done: false, priority: 1, tags: ['ui'] }] },
      { id: 'c2', title: 'Doing', doneColumn: false, cards: [{ id: 'k3', text: 'Vehicle spawn rework', done: false, priority: 2, tags: ['release'], due: new Date(Date.now() + 86400000).toISOString().slice(0, 10) }] },
      { id: 'c3', title: 'Done', doneColumn: true, cards: [{ id: 'k4', text: 'SAIN pathing review', done: true, priority: 0, tags: [] }] }
    ] } })
    const lvl = { width: 24, height: 16, tileW: 32, tileH: 32, tilesets: [{ id: 'ts1', name: 'Blockout', kind: 'builtin', tileW: 32, tileH: 32, columns: 8, count: 8, colors: ['#8d939a', '#3b4148', '#3d7ab8', '#7a6a4f', '#b7863b', '#c8453c', '#5e8f4a', '#6b6b6b'], names: ['Floor', 'Wall', 'Water', 'Cover', 'Door', 'Hazard', 'Grass', 'Road'] }],
      layers: [
        { id: 'l1', name: 'Ground', kind: 'tiles', visible: true, locked: false, opacity: 1, tiles: Array.from({ length: 384 }, (_, i) => ((i % 24) > 2 && (i % 24) < 21 && Math.floor(i / 24) > 1 && Math.floor(i / 24) < 14 ? 1 : 7)) },
        { id: 'l2', name: 'Walls', kind: 'tiles', visible: true, locked: false, opacity: 1, tiles: Array.from({ length: 384 }, (_, i) => ((i % 24) === 3 || (i % 24) === 20 || Math.floor(i / 24) === 2 || Math.floor(i / 24) === 13 ? 2 : 0)) },
        { id: 'l3', name: 'Objects', kind: 'objects', visible: true, locked: false, opacity: 1, objects: [{ id: 'o1', kind: 'spawn', x: 5, y: 5, name: 'Player start', props: {} }, { id: 'o2', kind: 'enemy', x: 16, y: 9, name: 'Guard', props: { patrol: 'loop' } }] }
      ] }
    add({ id: 'sht000000001', type: 'sheet', x: 0, y: 620, w: 520, h: 260, data: { name: 'Budget', rows: 30, cols: 6, colWidths: {}, formats: { B6: { kind: 'currency' }, C6: { kind: 'percent' } }, cells: {
      A1: 'Item', B1: 'Cost', C1: 'Share', A2: 'Servers', B2: '120', A3: 'Mods', B3: '45', A4: 'Website', B4: '30', A5: 'Discord', B5: '0', A6: 'Total', B6: '=SUM(B2:B5)', C6: '=B6/B6',
      C2: '=B2/$B$6', C3: '=B3/$B$6', C4: '=B4/$B$6', C5: '=B5/$B$6' } } })
    add({ id: 'cht000000001', type: 'chart', x: 560, y: 820, w: 420, h: 280, data: { title: 'Monthly cost', kind: 'bar', source: { nodeId: 'sht000000001', range: 'A1:B5', seriesIn: 'cols', headers: true }, staticData: { labels: [], series: [] }, stacked: false } })
    add({ id: 'lvl000000001', type: 'level', x: 1100, y: 0, w: 420, h: 320, data: { title: 'Compound sketch', level: lvl, images: {} } })
  })
  await page.keyboard.press('1')
  await page.waitForTimeout(800)
  await page.screenshot({ path: 'test-results/shots/tour-board.png' })
  await page.evaluate(() => (window as any).__planboard.workspace.getState().setFocus('map000000001'))
  await page.waitForTimeout(800)
  await page.screenshot({ path: 'test-results/shots/tour-map.png' })
  await page.evaluate(() => (window as any).__planboard.workspace.getState().setFocus(null))
  await page.evaluate(() => (window as any).__planboard.workspace.getState().setFocus('gbx000000001'))
  await page.waitForTimeout(1200)
  await page.screenshot({ path: 'test-results/shots/tour-greybox.png' })
  await page.evaluate(() => (window as any).__planboard.workspace.getState().setFocus(null))
  await page.waitForTimeout(800)
  await page.evaluate(() => (window as any).__planboard.workspace.getState().setFocus('sht000000001'))
  await page.waitForTimeout(800)
  await page.screenshot({ path: 'test-results/shots/tour-sheet.png' })
  await page.evaluate(() => (window as any).__planboard.workspace.getState().setFocus(null))
  await page.waitForTimeout(300)
  await page.evaluate(() => (window as any).__planboard.workspace.getState().setFocus('lvl000000001'))
  await page.waitForTimeout(1000)
  await page.screenshot({ path: 'test-results/shots/tour-level.png' })
  await page.evaluate(() => (window as any).__planboard.workspace.getState().setFocus(null))
  await page.waitForTimeout(600)
  await page.evaluate(() => (window as any).__planboard.workspace.getState().setView('tasks'))
  await page.waitForTimeout(400)
  await page.screenshot({ path: 'test-results/shots/tour-tasks.png' })
  expect(errors, errors.join('\n')).toEqual([])
  await app.close()
})
