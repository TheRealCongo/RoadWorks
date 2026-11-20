/**
 * Builds the built-in templates in resources/templates/*.roadworks.
 * Run: npx esbuild scripts/make-templates.ts --bundle --platform=node --outfile=out/make-templates.cjs && node out/make-templates.cjs
 */
import { writeFileSync, mkdirSync } from 'fs'
import { join } from 'path'
import { createBoard, type Board, type NodeRecord, type EdgeRecord } from '../src/shared/model'
import { newId } from '../src/shared/ids'
import { buildPackageZip } from '../src/main/workspace/packages'
import type { TaskItem } from '../src/shared/tasks'

type PM = { type: string; attrs?: Record<string, unknown>; content?: PM[]; text?: string; marks?: { type: string }[] }

const text = (t: string, bold = false): PM => ({ type: 'text', text: t, ...(bold ? { marks: [{ type: 'bold' }] } : {}) })
const p = (...parts: (string | PM)[]): PM => {
  const content = parts.filter((x) => x !== '').map((x) => (typeof x === 'string' ? text(x) : x))
  return content.length ? { type: 'paragraph', content } : { type: 'paragraph' }
}
const h = (level: number, t: string): PM => ({ type: 'heading', attrs: { level }, content: [text(t)] })
const ul = (...items: string[]): PM => ({ type: 'bulletList', content: items.map((i) => ({ type: 'listItem', content: [p(i)] })) })
const tasks = (...items: string[]): PM => ({ type: 'taskList', content: items.map((i) => ({ type: 'taskItem', attrs: { checked: false }, content: [p(i)] })) })
const doc = (...content: PM[]): PM => ({ type: 'doc', content })

let z = 1
function node(type: string, x: number, y: number, w: number, h: number, data: unknown, extra: Partial<NodeRecord> = {}): NodeRecord {
  return { id: newId(), type, x, y, w, h, z: z++, data, dataVersion: 1, ...extra }
}
const task = (t: string, extra: Partial<TaskItem> = {}): TaskItem => ({ id: newId(), text: t, done: false, priority: 0, tags: [], ...extra })
const edge = (from: NodeRecord, to: NodeRecord, label?: string): EdgeRecord => ({ id: newId(), from: from.id, to: to.id, ...(label ? { label } : {}), style: { line: 'solid', arrow: 'end', curve: 'bezier', width: 2 } })

/** Puts nodes inside a frame (child coordinates are relative to the frame). */
function frame(title: string, x: number, y: number, w: number, hgt: number, children: NodeRecord[], color?: string): NodeRecord[] {
  const f = node('frame', x, y, w, hgt, { title }, color ? { color } : {})
  f.z = -100 + z++
  return [f, ...children.map((c) => ({ ...c, parentId: f.id }))]
}

function emptyMap(title: string): unknown {
  return {
    title,
    asset: null,
    natural: { w: 3200, h: 3200 },
    calib: { widthM: 12800, heightM: 12800, origin: 'bl' },
    preset: 'everon',
    gridDigits: 6,
    showGrid: true,
    layers: [
      { id: 'friendly', name: 'Friendly', visible: true, locked: false },
      { id: 'enemy', name: 'Enemy', visible: true, locked: false },
      { id: 'control', name: 'Control measures', visible: true, locked: false }
    ],
    items: []
  }
}

function today(offsetDays = 0): string {
  const d = new Date(Date.now() + offsetDays * 86400000)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function pkg(file: string, title: string, description: string, b: Board): void {
  b.frameOrder = b.nodes.filter((n) => n.type === 'frame').map((n) => n.id)
  const bytes = buildPackageZip({
    manifest: { format: 'planboard-package', version: 1, title, description, rootBoardId: b.id, createdAt: new Date().toISOString(), boardCount: 1, assetCount: 0 },
    boards: [b],
    assets: new Map()
  })
  const dir = join(__dirname, '..', 'resources', 'templates')
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, file), bytes)
  console.log('wrote', file, bytes.length, 'bytes')
}

// ---------- OPORD ----------
{
  z = 1
  const b = createBoard('OPORD', null)
  const W = 620
  const H = 520
  b.nodes.push(
    node('title', 0, -140, 900, 72, { text: 'Operation order', size: 1, align: 'left' }),
    node('sticky', 940, -170, 220, 150, { text: 'Fill each frame, then Export > PDF: one page per paragraph.', colorIdx: 1 }),
    ...frame('1. Situation', 0, 0, W, H, [
      node('note', 20, 20, W - 40, 220, { doc: doc(h(2, 'Enemy forces'), ul('Composition, disposition, strength', 'Most likely course of action', 'Most dangerous course of action')) }),
      node('note', 20, 260, W - 40, 230, { doc: doc(h(2, 'Friendly forces'), ul('Higher unit mission and intent', 'Adjacent units', 'Attachments and detachments'), h(3, 'Terrain and weather'), ul('Key terrain, avenues of approach', 'Light and weather at H-hour')) })
    ]),
    ...frame('2. Mission', 680, 0, W, H, [
      node('title', 20, 20, W - 40, 60, { text: 'Who, what, when, where, why', size: 3, align: 'left' }),
      node('note', 20, 100, W - 40, 390, { doc: doc(p('1st Platoon '), p(text('attacks', true), ' to seize OBJ ____ at grid ___ ___ NLT ____ in order to ____.')) })
    ]),
    ...frame('3. Execution', 0, 580, W * 2 + 60, 760, [
      node('note', 20, 20, 560, 220, { doc: doc(h(2, "Commander's intent"), p('Purpose, key tasks, end state.')) }),
      node('note', 20, 260, 560, 470, { doc: doc(h(2, 'Concept of operations'), ul('Phase 1: movement to the line of departure', 'Phase 2: actions on the objective', 'Phase 3: consolidation and reorganisation'), h(3, 'Tasks to subordinate units'), ul('1st squad:', '2nd squad:', 'Weapons squad:'), h(3, 'Coordinating instructions'), ul('Timings (H-hour, LD, NLT)', 'Rules of engagement', 'Rally points and actions on contact')) }),
      node('map', 600, 20, 680, 710, emptyMap('Operations map'))
    ]),
    ...frame('4. Sustainment', 0, 1400, W, H, [
      node('note', 20, 20, W - 40, H - 40, { doc: doc(h(2, 'Logistics'), ul('Ammunition and resupply point', 'Vehicles and fuel'), h(2, 'Medical'), ul('CASEVAC plan and casualty collection point', 'Medics and their positions')) })
    ]),
    ...frame('5. Command and signal', 680, 1400, W, H, [
      node('note', 20, 20, W - 40, 230, { doc: doc(h(2, 'Command'), ul('Location of the leader', 'Succession of command')) }),
      node('sheet', 20, 270, W - 40, 230, { name: 'Signal', rows: 20, cols: 4, cells: { A1: 'Net', B1: 'Frequency', C1: 'Call sign', D1: 'Notes', A2: 'Platoon', A3: 'Company', A4: 'Air', A5: 'Code words' }, formats: {}, colWidths: { 0: 120, 1: 100, 2: 110, 3: 180 } })
    ])
  )
  pkg('opord.roadworks', 'OPORD (5-paragraph order)', 'Situation, Mission, Execution, Sustainment, Command and signal, one frame each, with an operations map. Exports as a PDF briefing.', b)
}

// ---------- Mod roadmap ----------
{
  z = 1
  const b = createBoard('Mod roadmap', null)
  const vision = node('note', 0, 100, 380, 260, { doc: doc(h(2, 'Vision'), p('One paragraph: what the mod is and who it is for.'), h(3, 'Pillars'), ul('Pillar 1', 'Pillar 2', 'Pillar 3')) })
  const kanban = node('kanban', 420, 100, 980, 480, {
    title: 'Work',
    columns: [
      { id: newId(), title: 'Backlog', doneColumn: false, cards: [task('Write the design doc', { tags: ['design'] }), task('Prototype the core mechanic', { priority: 2 })] },
      { id: newId(), title: 'In progress', doneColumn: false, cards: [] },
      { id: newId(), title: 'Testing', doneColumn: false, cards: [] },
      { id: newId(), title: 'Released', doneColumn: true, cards: [] }
    ]
  })
  const release = node('todo', 0, 400, 380, 300, {
    title: 'Release checklist',
    hideDone: false,
    items: [task('Bump the version'), task('Test on a dedicated server'), task('Update the Workshop page and screenshots'), task('Write the changelog'), task('Announce on Discord')]
  })
  b.nodes.push(
    node('title', 0, 0, 800, 72, { text: 'Mod roadmap', size: 1, align: 'left' }),
    vision,
    kanban,
    release,
    node('calendar', 420, 620, 600, 460, { title: 'Milestones', view: 'month', cursor: today(), scope: { kind: 'board' }, showTasks: true, events: [] }),
    node('sticky', 1060, 620, 220, 200, { text: 'Drag cards right as work moves. Cards in Released count as done.', colorIdx: 3 })
  )
  b.edges.push(edge(vision, kanban, 'drives'))
  pkg('mod-roadmap.roadworks', 'Mod roadmap', 'Vision, a kanban from backlog to release, a release checklist and a milestones calendar.', b)
}

// ---------- Mission design doc ----------
{
  z = 1
  const b = createBoard('Mission design', null)
  const ch = (title: string, ...content: PM[]): unknown => ({ id: newId(), title, doc: doc(...content) })
  b.nodes.push(
    node('title', 0, 0, 900, 72, { text: 'Mission design', size: 1, align: 'left' }),
    node('book', 0, 100, 240, 320, {
      title: 'Mission design doc',
      subtitle: 'Scenario name',
      chapters: [
        ch('Overview', p('Player count, game mode, length, terrain.'), h(3, 'Pitch'), p('Two sentences a player would read in the server browser.')),
        ch('Factions and loadouts', ul('BLUFOR:', 'OPFOR:', 'Independent:')),
        ch('Objectives and flow', tasks('Insertion', 'Primary objective', 'Secondary objective', 'Extraction')),
        ch('AI and spawns', p('Patrol routes, garrisons, reinforcement triggers.')),
        ch('Scripting notes', p('Game mode components, triggers, task framework setup.'))
      ]
    }),
    node('map', 280, 100, 620, 620, emptyMap('Mission map')),
    node('todo', 940, 100, 340, 320, { title: 'Build checklist', hideDone: false, items: [task('Place spawn points'), task('Set up the game mode and factions'), task('Add tasks and triggers'), task('Playtest with 4+ players'), task('Fix bugs from the playtest')] }),
    node('code', 940, 460, 460, 260, { title: 'Snippets', lang: 'enforce', code: '// Paste Enforce Script snippets for this mission here\n', wrap: false })
  )
  pkg('mission-design.roadworks', 'Mission design doc', 'A chaptered design doc, a mission map, a build checklist and a place for script snippets.', b)
}

// ---------- Level design doc ----------
{
  z = 1
  const b = createBoard('Level design', null)
  const level = { width: 40, height: 30, tileW: 32, tileH: 32, tilesets: [{ id: 'ts1', name: 'Blockout', kind: 'builtin', tileW: 32, tileH: 32, columns: 8, count: 8, colors: ['#8d939a', '#3b4148', '#3d7ab8', '#7a6a4f', '#b7863b', '#c8453c', '#5e8f4a', '#6b6b6b'], names: ['Floor', 'Wall', 'Water', 'Cover', 'Door', 'Hazard', 'Grass', 'Road'] }], layers: [{ id: 'l1', name: 'Ground', kind: 'tiles', visible: true, locked: false, opacity: 1, tiles: new Array(1200).fill(0) }, { id: 'l2', name: 'Walls', kind: 'tiles', visible: true, locked: false, opacity: 1, tiles: new Array(1200).fill(0) }, { id: 'l3', name: 'Objects', kind: 'objects', visible: true, locked: false, opacity: 1, objects: [] }] }
  b.nodes.push(
    node('title', 0, -120, 900, 72, { text: 'Level design', size: 1, align: 'left' }),
    ...frame('Goals', 0, 0, 520, 420, [node('note', 20, 20, 480, 380, { doc: doc(h(2, 'What this level is for'), ul('Player goal', 'Pacing: calm, build-up, peak, release', 'New mechanic or idea it teaches'), h(3, 'Success looks like'), p('How you will know it plays well.')) })]),
    ...frame('Layout', 580, 0, 620, 420, [node('level', 20, 20, 580, 380, { title: 'Layout sketch', level, images: {} })]),
    ...frame('Blockout', 0, 480, 620, 460, [node('greybox', 20, 20, 580, 420, { title: 'Blockout', snap: 0.5, showFigure: true, objects: [] })]),
    ...frame('Metrics', 680, 480, 520, 460, [
      node('sheet', 20, 20, 480, 300, { name: 'Metrics', rows: 20, cols: 3, cells: { A1: 'Element', B1: 'Size (m)', C1: 'Notes', A2: 'Player height', B2: '1.8', A3: 'Door', B3: '1 x 2.2', A4: 'Corridor width', B4: '2', A5: 'Low cover', B5: '1', A6: 'High cover', B6: '1.8', A7: 'Jump-up ledge', B7: '1.2' }, formats: {}, colWidths: { 0: 150, 1: 90, 2: 200 } }),
      node('sticky', 20, 340, 220, 100, { text: 'Drop reference images anywhere on this board.', colorIdx: 4 })
    ])
  )
  pkg('level-design.roadworks', 'Level design doc', 'Goals, a 2D layout sketch, a 3D blockout and a metrics sheet, one frame each.', b)
}

// ---------- Weekly planner ----------
{
  z = 1
  const b = createBoard('Weekly planner', null)
  b.nodes.push(
    node('title', 0, 0, 800, 72, { text: 'This week', size: 1, align: 'left' }),
    node('calendar', 0, 100, 640, 520, { title: 'Week', view: 'week', cursor: today(), scope: { kind: 'workspace' }, showTasks: true, events: [] }),
    node('todo', 680, 100, 340, 300, { title: 'Top 3', hideDone: false, items: [task('', { priority: 3 }), task('', { priority: 3 }), task('', { priority: 3 })] }),
    node('todo', 680, 430, 340, 190, { title: 'Waiting on', hideDone: false, items: [] }),
    node('note', 1060, 100, 340, 520, { doc: doc(h(2, 'Weekly review'), tasks('Inbox to zero', 'Check overdue tasks', 'Plan the top 3 for next week'), h(3, 'Wins'), p(''), h(3, 'Lessons'), p('')) }),
    node('clock', 680, 650, 340, 220, { title: 'Focus', mode: 'pomodoro', zones: ['local', 'UTC'], pomo: { workMin: 25, breakMin: 5, phase: 'work' }, sw: { accumulatedMs: 0, laps: [] } })
  )
  pkg('weekly-planner.roadworks', 'Weekly planner', 'A week calendar with every due task, a top-3 list, a waiting-on list, a weekly review and a focus timer.', b)
}

// ---------- Bug triage ----------
{
  z = 1
  const b = createBoard('Bug triage', null)
  b.nodes.push(
    node('title', 0, 0, 800, 72, { text: 'Bug triage', size: 1, align: 'left' }),
    node('kanban', 0, 100, 1240, 520, {
      title: 'Bugs',
      columns: [
        { id: newId(), title: 'New', doneColumn: false, cards: [] },
        { id: newId(), title: 'Confirmed', doneColumn: false, cards: [] },
        { id: newId(), title: 'In progress', doneColumn: false, cards: [] },
        { id: newId(), title: 'Fixed', doneColumn: true, cards: [] },
        { id: newId(), title: "Won't fix", doneColumn: true, cards: [] }
      ]
    }),
    node('note', 1280, 100, 380, 520, { doc: doc(h(2, 'Report template'), h(3, 'Steps to reproduce'), { type: 'orderedList', attrs: { start: 1 }, content: [{ type: 'listItem', content: [p('')] }] }, h(3, 'Expected'), p(''), h(3, 'Actual'), p(''), h(3, 'Build and server'), p('Version, mods loaded, listen or dedicated server')) }),
    node('code', 0, 660, 760, 300, { title: 'Log excerpt', lang: 'plain', code: 'Paste the relevant console.log / script.log lines here', wrap: true }),
    node('sticky', 800, 660, 240, 200, { text: 'Priority: !high crashes and data loss, !med broken features, !low polish.', colorIdx: 2 })
  )
  pkg('bug-triage.roadworks', 'Bug triage', 'A five-stage bug board, a report template and a place for log excerpts.', b)
}
