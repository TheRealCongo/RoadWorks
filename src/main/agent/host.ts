import { app, BrowserWindow, net } from 'electron'
import { promises as fsp } from 'fs'
import { extname, basename } from 'path'
import type { McpHost, ToolResult } from '../../shared/agent/mcpProtocol'
import { errorResult } from '../../shared/agent/mcpProtocol'
import { MCP_INSTRUCTIONS, MCP_SERVER_NAME, TOOLS, TOOL_BY_NAME } from '../../shared/agent/tools'
import { loadSettings } from '../settings'
import { state } from '../state'
import { callRenderer, whenAgentReady, type CallMeta } from './bridge'
import { renderRegion } from './render'
import { ROADMAP_TOOL_NAMES } from '../../shared/roadmap/tools'
import { callRoadmapTool } from '../roadmap/ipc'
import { KIT_TOOL_NAMES, KIT_WINDOW_TOOLS } from '../../shared/distributionTools'
import { roadmapDrafts } from '../../shared/distribution'
import type { RoadmapDoc } from '../../shared/roadmap/model'
import { changeKit, readKit } from '../distribution/kits'

/** get_kit and update_kit, against the kit file in the workspace. */
async function runKitTool(name: string, project: string, a: Record<string, unknown>, doc: RoadmapDoc): Promise<unknown> {
  if (name === 'get_kit') {
    const kit = await readKit(project)
    return { kit, roadmap: { project: doc.projects[project].name, ...roadmapDrafts(doc, project, kit.setup.since) } }
  }
  const patch: Record<string, unknown> = {}
  for (const k of ['version', 'setup', 'info', 'discord', 'showcase', 'gif']) if (a[k] !== undefined) patch[k] = a[k]
  // "" clears a picture choice.
  const d = patch.discord as Record<string, unknown> | undefined
  if (d) for (const k of ['image', 'thumbnail']) if (d[k] === '') d[k] = null
  if (a.captions && typeof a.captions === 'object') {
    const kit = await readKit(project)
    const caps = a.captions as Record<string, unknown>
    patch.media = kit.media.map((m) => (typeof caps[m.id] === 'string' ? { ...m, caption: caps[m.id] } : m))
  }
  const kit = await changeKit(project, patch)
  return { ok: true, kit }
}

const IMAGE_EXT = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp'])
const MAX_IMAGE = 40 * 1024 * 1024

/** Activity for the Settings log and the "Claude added 6 items · Undo" toast. */
function activity(meta: CallMeta, tool: string, ok: boolean, detail: string): void {
  const w = state.win
  if (w && !w.isDestroyed()) w.webContents.send('pb:agent.activity', { at: new Date().toISOString(), client: meta.client, runId: meta.runId, tool, ok, detail })
}

async function imageBytes(source: string): Promise<{ bytes: Uint8Array; name: string }> {
  const s = source.trim()
  const data = /^data:image\/([a-z0-9.+-]+);base64,(.*)$/i.exec(s)
  if (data) return { bytes: new Uint8Array(Buffer.from(data[2], 'base64')), name: `image.${data[1].replace('svg+xml', 'svg').replace('jpeg', 'jpg')}` }
  if (/^https?:\/\//i.test(s)) {
    const res = await net.fetch(s, { headers: { 'User-Agent': 'RoadWorks' } })
    if (!res.ok) throw new Error(`could not download the image (${res.status})`)
    const buf = new Uint8Array(await res.arrayBuffer())
    if (buf.byteLength > MAX_IMAGE) throw new Error('the image is over 40 MB')
    const fromUrl = basename(new URL(s).pathname) || 'image'
    const type = (res.headers.get('content-type') ?? '').split('/')[1]?.split(';')[0]
    return { bytes: buf, name: extname(fromUrl) ? fromUrl : `${fromUrl}.${type === 'jpeg' ? 'jpg' : type || 'png'}` }
  }
  const ext = extname(s).slice(1).toLowerCase()
  if (!IMAGE_EXT.has(ext)) throw new Error('add_image takes png, jpg, gif, webp, svg or bmp files')
  const st = await fsp.stat(s)
  if (st.size > MAX_IMAGE) throw new Error('the image is over 40 MB')
  return { bytes: new Uint8Array(await fsp.readFile(s)), name: basename(s) }
}

/** The local MCP host: tool list, the write switch, and where each tool runs. */
export const agentHost: McpHost<CallMeta> = {
  serverInfo: { name: MCP_SERVER_NAME, version: app.getVersion() },
  instructions: MCP_INSTRUCTIONS,
  tools: () => TOOLS,
  async call(name, args, meta): Promise<ToolResult> {
    const def = TOOL_BY_NAME.get(name)
    if (!def) return errorResult(`Unknown tool ${name}`)
    // Just started (or reloading): wait until the window has opened its workspace, for every tool, renderer or not.
    if (!(await whenAgentReady(60_000))) return errorResult('RoadWorks did not finish starting within 60 s. Try again in a moment.')
    const settings = await loadSettings()
    if (def.write && !settings.agentsCanEdit) return errorResult('The user has turned off agent editing in RoadWorks (Settings → Agents). Read-only tools still work.')
    let result: ToolResult
    try {
      if (KIT_TOOL_NAMES.has(name)) {
        if (!state.roadmap || !state.store) return errorResult('Open a workspace in RoadWorks first.')
        const project = String(args.project ?? '')
        const doc = state.roadmap.current.doc
        if (!doc.projects[project]) return errorResult(`There's no project "${project}" in this workspace's roadmap (kits are for your own projects).`)
        if (KIT_WINDOW_TOOLS.has(name)) result = await callRenderer(name, args, meta)
        else {
          try {
            result = { content: [{ type: 'text', text: JSON.stringify(await runKitTool(name, project, args, doc), null, 1) }] }
          } catch (e) {
            result = errorResult((e as Error).message)
          }
        }
      } else if (name === 'create_card_board') {
        // Boards live in the window: it makes the board from the template, then links the card.
        if (!state.roadmap) return errorResult('Open a workspace in RoadWorks first.')
        result = await callRenderer(name, args, meta)
      } else if (ROADMAP_TOOL_NAMES.has(name)) {
        // The roadmap lives in main: no renderer round trip.
        if (!state.roadmap) return errorResult('Open a workspace in RoadWorks first.')
        try {
          result = { content: [{ type: 'text', text: await callRoadmapTool(name, args) }] }
        } catch (e) {
          result = errorResult((e as Error).message)
        }
      } else if (name === 'add_image') {
        if (!state.store) return errorResult('Open a workspace in RoadWorks first.')
        const { bytes, name: file } = await imageBytes(String(args.source ?? ''))
        const asset = await state.store.assets.importBytes(bytes, file)
        result = await callRenderer('add_image_asset', { ...args, asset }, meta)
      } else if (name === 'render') {
        const plan = await callRenderer('render_plan', args, meta)
        if (plan.isError) return plan
        const p = JSON.parse((plan.content[0] as { text: string }).text)
        const png = await renderRegion(p.board, p.region, Math.min(2048, Math.max(256, Number(args.max_size) || 1600)), { linked: p.linked, archived: p.archived })
        result = { content: [{ type: 'image', data: png.toString('base64'), mimeType: 'image/png' }, { type: 'text', text: `Rendered ${p.label} (${Math.round(p.region.w)} x ${Math.round(p.region.h)} board px).` }] }
      } else {
        result = await callRenderer(name, args, meta)
      }
    } catch (e) {
      result = errorResult((e as Error).message)
    }
    const text = result.content.find((c) => c.type === 'text') as { text: string } | undefined
    activity(meta, name, !result.isError, text ? text.text.slice(0, 160) : 'image')
    return result
  }
}

export function windows(): BrowserWindow[] {
  return BrowserWindow.getAllWindows()
}
