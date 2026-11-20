import type { Author, Board, NodeRecord } from '@shared/model'
import { newId } from '@shared/ids'
import { nowIso } from '@shared/model'
import type { ToolResult } from '@shared/agent/mcpProtocol'
import { errorResult, textResult } from '@shared/agent/mcpProtocol'
import {
  AgentError, LIBRARY_LIMIT, SEARCH_LIMIT, addNodes, arrangeOp, type NodeSpec, comment, connect, contentBounds, createFrame, deleteItems, draw, linkedBoards, listLimit, nodeById, absolutePos, resolve, summarizeBoard, updateNodes, type OpsContext
} from '@shared/agent/ops'
import { allNodeDefs, getNodeDef } from '../../nodes/registry'
import { useWorkspace, history } from '../../store/workspace'
import { useSettings } from '../../store/settings'
import { notify } from '../../store/notices'
import { refreshIndex, searchIndex } from '../search/searchIndex'
import { sanitizeSvg, svgSize } from '../library/sanitizeSvg'
import { iconNodeSize } from '../library/place'
import { boardLinkNode, cardBoardFromTemplate, ensureProjectBoard } from '../roadmap/cardBoards'
import { mediaFromBoard, withMedia } from '../distribution/kit'
import { canvasPng, drawShowcase } from '../distribution/compose'

export interface CallMeta {
  client: string
  runId?: string
}

const AGENT_COLORS: Record<string, string> = { claude: '#d97757', codex: '#10a37f' }

/** The agent as a comment author ("Claude (Sam's agent)"). */
export function agentAuthor(client: string): Author {
  const name = client.trim() || 'Agent'
  const key = name.toLowerCase().split(/[\s-]/)[0]
  const owner = useSettings.getState().settings.profile.name
  return { id: 'agent:' + key, name: owner ? `${name} (${owner}'s agent)` : name, color: AGENT_COLORS[key] ?? '#8a94a6', kind: 'agent' }
}

function ctxFor(meta: CallMeta): OpsContext {
  return {
    author: agentAuthor(meta.client),
    newId,
    now: nowIso,
    createData: (t) => {
      const def = getNodeDef(t)
      return def ? def.createData() : null
    },
    defaultSize: (t) => getNodeDef(t)?.defaultSize ?? null,
    dataVersion: (t) => getNodeDef(t)?.dataVersion ?? 1,
    textOf: (n: NodeRecord) => {
      try {
        return getNodeDef(n.type)?.toText(n.data) ?? ''
      } catch {
        return ''
      }
    },
    tasksOf: (n: NodeRecord) => {
      try {
        return getNodeDef(n.type)?.tasks?.(n.data) ?? []
      } catch {
        return []
      }
    }
  }
}

function boardOf(args: Record<string, unknown>): Board {
  const s = useWorkspace.getState()
  if (!s.root) throw new AgentError('No workspace is open in RoadWorks. Ask the user to open one.')
  const id = typeof args.board_id === 'string' && args.board_id ? args.board_id : s.currentBoardId
  const b = id ? s.boards[id] : undefined
  if (!b) throw new AgentError(id ? `No board with id "${id}". Call list_boards.` : 'No board is open. Pass board_id.')
  return b
}

// Calls from outside the Agent panel (Claude Code, Codex...) have no run id: calls less than two
// minutes apart from the same client form one undo step.
const sessions = new Map<string, { group: string; last: number }>()
function groupFor(meta: CallMeta): string {
  if (meta.runId) return 'run:' + meta.runId
  const now = Date.now()
  const s = sessions.get(meta.client)
  if (s && now - s.last < 120_000) {
    s.last = now
    return s.group
  }
  const group = `mcp:${meta.client}:${now}`
  sessions.set(meta.client, { group, last: now })
  return group
}

/** Applies a write as the agent, as part of the call's undo group, and offers Undo. */
function write<T>(b: Board, meta: CallMeta, what: string, fn: (d: Board) => T): T {
  let out: T | undefined
  let err: unknown
  const group = groupFor(meta)
  useWorkspace.getState().change(
    b.id,
    (d) => {
      try {
        out = fn(d)
      } catch (e) {
        err = e
        throw e
      }
    },
    undefined,
    { origin: 'agent', group }
  )
  if (err) throw err
  toast(b, meta, what, group)
  return out as T
}

let toastTimer: ReturnType<typeof setTimeout> | null = null
const pending: string[] = []
function toast(b: Board, meta: CallMeta, what: string, group: string): void {
  if (meta.runId) return // the Agent panel shows its own progress and Undo
  pending.push(what)
  if (toastTimer) clearTimeout(toastTimer)
  toastTimer = setTimeout(() => {
    toastTimer = null
    const summary = pending.splice(0).slice(-3).join(', ')
    notify('info', `${meta.client} ${summary} on “${b.title}”.`, {
      label: 'Undo',
      run: () => {
        const s = useWorkspace.getState()
        if (s.currentBoardId !== b.id) s.navigate(b.id)
        if (history.topGroup(b.id) === group) s.undo()
        else notify('warn', 'Something else changed this board since; undo it step by step with Ctrl+Z.')
      }
    })
  }, 900)
}

const plural = (n: number, w: string): string => `${n} ${w}${n === 1 ? '' : 's'}`

/** A link (portal) to a new board on its parent board, to the right of what is there, as the agent's change. */
function linkBoard(parentId: string, boardId: string, meta: CallMeta): void {
  write(useWorkspace.getState().boards[parentId], meta, 'made a board', (d) => {
    d.nodes.push(boardLinkNode(d, boardId))
  })
}

/** Runs one MCP tool in the renderer. Errors in the agent's input come back as error results. */
export async function runTool(name: string, args: Record<string, unknown>, meta: CallMeta): Promise<ToolResult> {
  try {
    return await dispatch(name, args, meta)
  } catch (e) {
    if (e instanceof AgentError) return errorResult(e.message)
    console.error('agent tool failed', name, e)
    return errorResult(`RoadWorks could not do that: ${(e as Error)?.message ?? e}`)
  }
}

async function dispatch(name: string, args: Record<string, unknown>, meta: CallMeta): Promise<ToolResult> {
  const s = useWorkspace.getState()
  const ctx = ctxFor(meta)
  switch (name) {
    case 'get_context': {
      const cur = s.currentBoardId ? s.boards[s.currentBoardId] : null
      const sets = await window.pb.library.sets().catch(() => [])
      return textResult({
        workspace: s.meta?.name ?? null,
        open_board: cur ? { id: cur.id, title: cur.title, bounds: contentBounds(cur) } : null,
        selection: { nodes: s.selection, strokes: s.strokeSelection },
        user: useSettings.getState().settings.profile.name,
        agents_can_edit: useSettings.getState().settings.agentsCanEdit,
        node_types: allNodeDefs().map((d) => {
          let hint: unknown = null
          try {
            hint = d.createData()
          } catch {
            hint = null
          }
          const json = JSON.stringify(hint)
          return { type: d.type, label: d.label, description: d.description, size: d.defaultSize, default_data: json && json.length < 600 ? hint : '(large; set with text)' }
        }),
        icon_sets: sets.map((x) => ({ id: x.id, name: x.name, icons: x.total })),
        notes: 'Positions are board pixels. New nodes without x/y go to the right of existing content.'
      })
    }
    case 'list_boards': {
      if (!s.meta) throw new AgentError('No workspace is open.')
      return textResult(
        Object.values(s.boards).map((b) => ({ id: b.id, title: b.title, parent_id: b.parentBoardId, nodes: b.nodes.length, archived: s.meta!.archived.includes(b.id) || undefined, open: b.id === s.currentBoardId || undefined }))
      )
    }
    case 'read_board':
      return textResult(summarizeBoard(boardOf(args), ctx, args.detail === 'full' ? 'full' : 'summary'))
    case 'search': {
      refreshIndex(s.boards)
      const hits = searchIndex.search(String(args.query ?? ''), listLimit('search', args.limit, SEARCH_LIMIT))
      return textResult(hits.map((h) => ({ kind: h.kind, board_id: h.boardId, node_id: h.nodeId, task_id: h.taskId, title: h.title, snippet: h.snippet })))
    }
    case 'get_selection': {
      const b = s.currentBoardId ? s.boards[s.currentBoardId] : null
      if (!b) return textResult({ nodes: [], strokes: [] })
      return textResult({ board_id: b.id, nodes: b.nodes.filter((n) => s.selection.includes(n.id)), strokes: b.strokes.filter((x) => s.strokeSelection.includes(x.id)) })
    }
    case 'list_threads': {
      const b = boardOf(args)
      const sum = summarizeBoard(b, ctx) as { threads: { resolved: boolean }[] }
      return textResult(args.open_only ? sum.threads.filter((t) => !t.resolved) : sum.threads)
    }
    case 'search_library': {
      const q = String(args.query ?? '')
      const limit = listLimit('search_library', args.limit, LIBRARY_LIMIT)
      const icons = await window.pb.library.search(q, { limit })
      const own = [...(await window.pb.library.list('mine').catch(() => [])), ...(await window.pb.library.list('workspace').catch(() => []))]
        .filter((i) => (i.name + ' ' + i.tags.join(' ')).toLowerCase().includes(q.toLowerCase()))
        .slice(0, 10)
      return textResult({ icons, own_library: own.map((i) => ({ id: i.id, name: i.name, collection: i.collection, tags: i.tags })) })
    }
    case 'add_kit_media': {
      // Pictures and clips already on a board (never made up) into a project's kit.
      const project = String(args.project ?? '')
      const b = boardOf(args.board ? { board_id: args.board } : {})
      const add = mediaFromBoard(b.id, typeof args.node === 'string' ? args.node : undefined)
      if (!add.length) throw new AgentError(args.node ? 'That node is not a picture or clip with a file.' : `“${b.title}” has no pictures or clips.`)
      const kit = await window.pb.dist.get(project)
      const saved = await window.pb.dist.change(project, { media: withMedia(kit, add) })
      const added = saved.media.filter((m) => add.some((a) => a.asset.id === m.asset.id))
      return textResult({ ok: true, added: added.map((m) => ({ id: m.id, kind: m.kind, name: m.name, caption: m.caption })), total: saved.media.length })
    }
    case 'render_kit': {
      const project = String(args.project ?? '')
      const kit = await window.pb.dist.get(project)
      const roadmap = await window.pb.roadmap.get()
      const canvas = await drawShowcase(kit, roadmap?.doc.logo || null)
      const png = await canvasPng(canvas)
      let bin = ''
      for (let i = 0; i < png.length; i += 0x8000) bin += String.fromCharCode(...png.subarray(i, i + 0x8000))
      return {
        content: [
          { type: 'image', data: btoa(bin), mimeType: 'image/png' },
          { type: 'text', text: `Showcase “${kit.showcase.layout}” at ${canvas.width} x ${canvas.height}, with ${kit.showcase.images.length} picture(s).` }
        ]
      }
    }
    case 'create_card_board': {
      // A board from a template, under the card's project, linked to the card (its kanban then follows the card).
      const cardId = String(args.card ?? '')
      const roadmap = await window.pb.roadmap.get()
      const card = roadmap?.doc.items[cardId]
      if (!card) throw new AgentError(`There's no card "${cardId}" in this workspace's roadmap.`)
      const wanted = String(args.template ?? 'Bug triage').trim().toLowerCase()
      const templates = await window.pb.pkg.listTemplates()
      const tpl = templates.find((t) => t.title.toLowerCase() === wanted) ?? templates.find((t) => t.title.toLowerCase().includes(wanted))
      if (!tpl) throw new AgentError(`No template called "${args.template}". Templates: ${templates.map((t) => t.title).join(', ')}.`)
      const parent = await ensureProjectBoard(card.project)
      if (!parent) throw new AgentError("Could not make the project's board.")
      const title = typeof args.title === 'string' && args.title.trim() ? args.title.trim() : `${tpl.title}: ${card.t}`
      const boardId = await cardBoardFromTemplate(tpl.path, parent, title, (p, id) => linkBoard(p, id, meta))
      if (!boardId) throw new AgentError('Could not make the board from the template.')
      await window.pb.roadmap.apply('update', 'items', cardId, { board: boardId })
      return textResult({ ok: true, board: { id: boardId, title }, card: cardId, template: tpl.title, note: "The card is on the board's kanban now and moves with its status." })
    }
    case 'render_plan': {
      // Internal: main asks what to render; the picture itself is made in a hidden window.
      const b = boardOf(args)
      let region = contentBounds(b)
      let label = `board “${b.title}”`
      if (typeof args.frame_id === 'string') {
        const f = nodeById(b, args.frame_id)
        region = { ...absolutePos(b, f.id), w: f.w, h: f.h }
        label = `frame “${(f.data as { title?: string }).title ?? 'Frame'}”`
      } else if (Array.isArray(args.ids) && args.ids.length) {
        let x0 = Infinity
        let y0 = Infinity
        let x1 = -Infinity
        let y1 = -Infinity
        for (const id of args.ids as string[]) {
          const n = nodeById(b, id)
          const p = absolutePos(b, id)
          x0 = Math.min(x0, p.x)
          y0 = Math.min(y0, p.y)
          x1 = Math.max(x1, p.x + n.w)
          y1 = Math.max(y1, p.y + n.h)
        }
        region = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }
        label = plural(args.ids.length, 'node')
      }
      if (!region) throw new AgentError('The board is empty: nothing to render.')
      // The render window holds only what it is given: the boards this one links to come along for its board links.
      return textResult({ board: b, region, label, linked: linkedBoards(b, s.boards), archived: s.meta?.archived ?? [] })
    }
    case 'create_board': {
      if (!s.meta) throw new AgentError('No workspace is open.')
      if (typeof args.parent_id === 'string' && args.parent_id && !s.boards[args.parent_id]) throw new AgentError(`No board with id "${args.parent_id}" to put the new board under. Call list_boards.`)
      const parentId = typeof args.parent_id === 'string' && args.parent_id ? args.parent_id : s.currentBoardId ?? s.meta.rootBoardId
      const nb = s.createBoard(parentId, String(args.title ?? 'New board').slice(0, 120))
      linkBoard(parentId, nb.id, meta)
      return textResult({ board_id: nb.id, parent_id: parentId })
    }
    case 'add_nodes': {
      const b = boardOf(args)
      const created = write(b, meta, `added ${plural((args.nodes as unknown[])?.length ?? 0, 'card')}`, (d) => addNodes(d, args.nodes as never, ctx))
      return textResult({ created })
    }
    case 'update_nodes': {
      const b = boardOf(args)
      const ids = write(b, meta, 'edited cards', (d) => updateNodes(d, args.updates as never, ctx))
      return textResult({ updated: ids })
    }
    case 'delete_items': {
      const b = boardOf(args)
      const r = write(b, meta, 'deleted items', (d) => deleteItems(d, (args.ids as string[]) ?? []))
      return textResult(r)
    }
    case 'connect': {
      const b = boardOf(args)
      return textResult({ edges: write(b, meta, 'connected cards', (d) => connect(d, args.edges as never, ctx)) })
    }
    case 'draw': {
      const b = boardOf(args)
      return textResult({ strokes: write(b, meta, `drew ${plural((args.shapes as unknown[])?.length ?? 0, 'shape')}`, (d) => draw(d, args.shapes as never, ctx)) })
    }
    case 'add_graphic': {
      const b = boardOf(args)
      const svg = sanitizeSvg(String(args.svg ?? ''))
      if (!svg) throw new AgentError('That SVG had nothing RoadWorks can show (it needs an <svg> root; scripts and external links are removed).')
      const sz = svgSize(svg)
      const k = sz ? Math.min(480 / sz.w, 360 / sz.h, 4) : 1
      const w = typeof args.w === 'number' ? args.w : sz ? Math.round(sz.w * k) : 320
      const h = typeof args.h === 'number' ? args.h : sz ? Math.round(sz.h * k) : 240
      const [c] = write(b, meta, 'added a graphic', (d) =>
        addNodes(d, [{ type: 'graphic', x: args.x as number, y: args.y as number, w, h, data: { svg, ...(args.title ? { title: String(args.title) } : {}) } }], ctx)
      )
      return textResult({ node_id: c.id, size: { w, h } })
    }
    case 'add_image_asset': {
      const b = boardOf(args)
      const asset = args.asset as { id: string; name: string }
      const [c] = write(b, meta, 'added an image', (d) =>
        addNodes(d, [{ type: 'image', x: args.x as number, y: args.y as number, w: args.w as number, h: args.h as number, data: { asset, caption: String(args.caption ?? ''), rotation: 0, strokes: [], fit: !args.w } }], ctx)
      )
      return textResult({ node_id: c.id })
    }
    case 'place_icons': {
      const b = boardOf(args)
      const list = (args.icons as Record<string, unknown>[]) ?? []
      const specs: NodeSpec[] = []
      for (const ic of list) {
        let set = typeof ic.set === 'string' ? ic.set : ''
        let iconName = typeof ic.name === 'string' ? ic.name : ''
        if ((!set || !iconName) && typeof ic.query === 'string') {
          const [hit] = await window.pb.library.search(ic.query, { limit: 1 })
          if (!hit) throw new AgentError(`No icon matches "${ic.query}".`)
          set = hit.set
          iconName = hit.name
        }
        if (!set || !iconName) throw new AgentError('Each icon needs set + name, or a query.')
        const size = typeof ic.size === 'number' ? { w: ic.size, h: ic.size } : iconNodeSize(0, 0, false)
        const data: Record<string, unknown> = { ref: { kind: 'icon', set, name: iconName }, labelPos: ic.label ? 'below' : 'none' }
        if (typeof ic.color === 'string') data.color = ic.color
        if (typeof ic.label === 'string') data.label = ic.label
        specs.push({ type: 'icon', x: ic.x as number, y: ic.y as number, w: size.w, h: size.h, data })
      }
      return textResult({ created: write(b, meta, `placed ${plural(specs.length, 'icon')}`, (d) => addNodes(d, specs, ctx)) })
    }
    case 'arrange': {
      const b = boardOf(args)
      const n = write(b, meta, 'arranged cards', (d) => arrangeOp(d, args as never, ctx))
      return textResult({ arranged: n })
    }
    case 'create_frame': {
      const b = boardOf(args)
      return textResult({ frame_id: write(b, meta, 'made a frame', (d) => createFrame(d, args as never, ctx)) })
    }
    case 'comment': {
      const b = boardOf(args)
      return textResult(write(b, meta, 'commented', (d) => comment(d, args as never, ctx)))
    }
    case 'resolve_thread': {
      const b = boardOf(args)
      write(b, meta, 'resolved a thread', (d) => resolve(d, String(args.thread_id), ctx))
      return textResult({ resolved: args.thread_id })
    }
    case 'open_board': {
      const id = String(args.board_id ?? '')
      if (!s.boards[id]) throw new AgentError(`No board with id "${id}".`)
      if (typeof args.node_id === 'string') s.revealNode(id, args.node_id)
      else s.navigate(id)
      return textResult({ shown: id })
    }
    default:
      throw new AgentError(`Unknown tool ${name}.`)
  }
}
