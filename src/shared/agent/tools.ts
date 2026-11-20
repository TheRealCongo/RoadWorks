/**
 * The tools RoadWorks offers agents over MCP. The desktop app serves all of them; the hub serves
 * the ones marked `hub` (no local files, no "current view"). Schemas are plain JSON Schema so
 * main, the hub and endpoint runners (OpenAI/Anthropic tool calling) share one definition.
 */
export interface ToolDef {
  name: string
  title: string
  description: string
  inputSchema: Record<string, unknown>
  /** Changes the board (refused when "Agents can edit" is off). */
  write: boolean
  /** Also served by the hub for shared boards. */
  hub: boolean
}

import { ROADMAP_INSTRUCTIONS, ROADMAP_TOOLS } from '../roadmap/tools'
import { KIT_TOOLS } from '../distributionTools'
import { LIBRARY_LIMIT, MIN_NODE_SIZE, SEARCH_LIMIT } from './ops'

const boardId = { type: 'string', description: 'Board id. Omit to use the board the user has open.' }
const num = { type: 'number' }
const str = { type: 'string' }
const limitOf = (l: { fallback: number; max: number }): Record<string, unknown> => ({
  type: 'number',
  description: `How many results to give: a whole number from 1 (most ${l.max}; default ${l.fallback}). A limit over ${l.max} is refused, not cut: narrow the query instead.`
})
const sizeOf = (what: string): Record<string, unknown> => ({
  type: 'number',
  description: `New ${what} in board pixels (smallest ${MIN_NODE_SIZE}). A smaller size is refused and nothing in the call changes.`
})

const NODE_TYPES_HINT =
  'Common types: note (Markdown text), sticky (short text), title (heading), todo (one task per line, "[x] " marks done), ' +
  'code (text = source), link (text = URL), videolink (data.url = video URL), frame (text = title), kanban ("## Column" lines then "- card" lines), ' +
  'icon (data.ref), graphic (use add_graphic), image (use add_image), board (nested board portal: data.boardId). Call get_context for every type.'

const BOARD_TOOLS: ToolDef[] = [
  {
    name: 'get_context',
    title: 'Get context',
    description: 'What the user is looking at: workspace, open board, selection, profile, the node types you can create (with data hints) and the icon sets. Call this first.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    write: false,
    hub: true
  },
  {
    name: 'list_boards',
    title: 'List boards',
    description: 'Every board with id, title, parent board and node count.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    write: false,
    hub: true
  },
  {
    name: 'read_board',
    title: 'Read a board',
    description: 'A board\'s nodes (id, type, position, size, title, text), edges, drawn strokes (summary), frames and comment threads. detail "full" adds each node\'s raw data.',
    inputSchema: { type: 'object', properties: { board_id: boardId, detail: { type: 'string', enum: ['summary', 'full'] } }, additionalProperties: false },
    write: false,
    hub: true
  },
  {
    name: 'search',
    title: 'Search the workspace',
    description: 'Full-text search across every board: nodes, tasks and board titles.',
    inputSchema: { type: 'object', properties: { query: str, limit: limitOf(SEARCH_LIMIT) }, required: ['query'], additionalProperties: false },
    write: false,
    hub: false
  },
  {
    name: 'get_selection',
    title: 'Get the selection',
    description: 'The nodes and drawn strokes the user has selected right now, in full. Use it for "this", "these", "the selected ...".',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    write: false,
    hub: true
  },
  {
    name: 'list_threads',
    title: 'List comment threads',
    description: 'Comment threads on a board with their comments.',
    inputSchema: { type: 'object', properties: { board_id: boardId, open_only: { type: 'boolean' } }, additionalProperties: false },
    write: false,
    hub: true
  },
  {
    name: 'search_library',
    title: 'Search the icon library',
    description: 'Icons and glyphs matching a query (Lucide, Tabler, Material Design, Pixelarticons, Game Icons, Fluent Emoji, the user\'s own library). Returns set + name for place_icons. The user\'s own library part lists at most 10 icons.',
    inputSchema: { type: 'object', properties: { query: str, limit: limitOf(LIBRARY_LIMIT) }, required: ['query'], additionalProperties: false },
    write: false,
    hub: true
  },
  {
    name: 'render',
    title: 'Render to an image',
    description: 'A PNG picture of a board, one frame, or some node ids, so you can check how your work looks. Max 2048 px on the long side.',
    inputSchema: {
      type: 'object',
      properties: { board_id: boardId, frame_id: str, ids: { type: 'array', items: str }, max_size: num },
      additionalProperties: false
    },
    write: false,
    hub: true
  },
  {
    name: 'create_board',
    title: 'Create a board',
    description: 'Makes a new board, nested under parent_id (default: the open board), with a portal card on the parent. Returns its id.',
    inputSchema: { type: 'object', properties: { title: str, parent_id: str }, required: ['title'], additionalProperties: false },
    write: true,
    hub: false
  },
  {
    name: 'add_nodes',
    title: 'Add nodes',
    description:
      'Adds cards to a board. Without x/y they are placed to the right of the existing content. `text` fills the node the natural way for its type; `data` sets raw node data (merged over the defaults). ' +
      'Give a node a `ref` to point other nodes in the same call at it (parent_ref, or connect after). ' + NODE_TYPES_HINT,
    inputSchema: {
      type: 'object',
      properties: {
        board_id: boardId,
        nodes: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              type: str,
              ref: { type: 'string', description: 'Your own name for this node, echoed back with its id.' },
              x: num,
              y: num,
              w: num,
              h: num,
              text: str,
              data: { type: 'object' },
              color: { type: 'string', description: 'Card tint, #rrggbb.' },
              parent_id: { type: 'string', description: 'Frame id to put the node in (x/y then relative to it).' },
              parent_ref: { type: 'string', description: 'ref of a frame created earlier in this call.' }
            },
            required: ['type']
          }
        }
      },
      required: ['nodes'],
      additionalProperties: false
    },
    write: true,
    hub: true
  },
  {
    name: 'update_nodes',
    title: 'Update nodes',
    description: 'Moves, resizes, recolours or edits nodes. `text` replaces the text the natural way for the type; `data_patch` shallow-merges into the data.',
    inputSchema: {
      type: 'object',
      properties: {
        board_id: boardId,
        updates: {
          type: 'array',
          items: {
            type: 'object',
            properties: { id: str, x: num, y: num, w: sizeOf('width'), h: sizeOf('height'), text: str, data_patch: { type: 'object' }, color: { type: ['string', 'null'] }, locked: { type: 'boolean' } },
            required: ['id']
          }
        }
      },
      required: ['updates'],
      additionalProperties: false
    },
    write: true,
    hub: true
  },
  {
    name: 'delete_items',
    title: 'Delete items',
    description: 'Deletes nodes, edges, drawn strokes or comment threads by id.',
    inputSchema: { type: 'object', properties: { board_id: boardId, ids: { type: 'array', items: str } }, required: ['ids'], additionalProperties: false },
    write: true,
    hub: true
  },
  {
    name: 'connect',
    title: 'Connect nodes',
    description: 'Draws arrows between nodes.',
    inputSchema: {
      type: 'object',
      properties: {
        board_id: boardId,
        edges: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              from: str,
              to: str,
              label: str,
              line: { type: 'string', enum: ['solid', 'dashed', 'dotted'] },
              arrow: { type: 'string', enum: ['none', 'end', 'both'] },
              curve: { type: 'string', enum: ['straight', 'bezier', 'step'] },
              color: str
            },
            required: ['from', 'to']
          }
        }
      },
      required: ['edges'],
      additionalProperties: false
    },
    write: true,
    hub: true
  },
  {
    name: 'draw',
    title: 'Draw shapes',
    description:
      'Draws on the board\'s drawing layer, in board coordinates. kinds: pen, highlighter, line, arrow (points), rect, ellipse, diamond, triangle, star, hexagon, callout (x,y,w,h), polygon (points), text (x,y,text). ' +
      'Style: color, size (stroke width), fill (#rrggbb or #rrggbbaa), dash (solid/dashed/dotted), opacity, rotation (degrees), behind (under the cards).',
    inputSchema: {
      type: 'object',
      properties: {
        board_id: boardId,
        shapes: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              kind: str,
              points: { type: 'array', items: { type: 'array', items: num } },
              x: num,
              y: num,
              w: num,
              h: num,
              text: str,
              font_size: num,
              color: str,
              size: num,
              fill: str,
              dash: { type: 'string', enum: ['solid', 'dashed', 'dotted'] },
              opacity: num,
              rotation: num,
              arrow_start: { type: 'boolean' },
              behind: { type: 'boolean' }
            },
            required: ['kind']
          }
        }
      },
      required: ['shapes'],
      additionalProperties: false
    },
    write: true,
    hub: true
  },
  {
    name: 'add_graphic',
    title: 'Add an SVG graphic',
    description: 'Adds an SVG as a graphic card: logos, banners, diagrams, badges, infographics. Scripts and external links are removed. Use a viewBox.',
    inputSchema: { type: 'object', properties: { board_id: boardId, svg: str, title: str, x: num, y: num, w: num, h: num }, required: ['svg'], additionalProperties: false },
    write: true,
    hub: true
  },
  {
    name: 'add_image',
    title: 'Add an image',
    description: 'Adds a picture from a local file path, an https URL or a data: URI.',
    inputSchema: { type: 'object', properties: { board_id: boardId, source: str, caption: str, x: num, y: num, w: num, h: num }, required: ['source'], additionalProperties: false },
    write: true,
    hub: false
  },
  {
    name: 'place_icons',
    title: 'Place icons',
    description: 'Places icons as cards. Give set + name (from search_library) or a query to take the best match.',
    inputSchema: {
      type: 'object',
      properties: {
        board_id: boardId,
        icons: {
          type: 'array',
          items: { type: 'object', properties: { set: str, name: str, query: str, x: num, y: num, size: num, color: str, label: str } }
        }
      },
      required: ['icons'],
      additionalProperties: false
    },
    write: true,
    hub: true
  },
  {
    name: 'arrange',
    title: 'Arrange nodes',
    description: 'Lays out nodes: grid, row, column, pack, flow (follows edges; direction LR or TB) or sort (sort_by type/color/tag/status/due/priority/title; group_frames puts each group in a labelled frame). Acts on ids, else a frame\'s children, else the whole board.',
    inputSchema: {
      type: 'object',
      properties: {
        board_id: boardId,
        ids: { type: 'array', items: str },
        frame_id: str,
        mode: { type: 'string', enum: ['grid', 'row', 'column', 'pack', 'flow', 'sort'] },
        sort_by: { type: 'string', enum: ['type', 'color', 'tag', 'status', 'due', 'priority', 'title'] },
        direction: { type: 'string', enum: ['LR', 'TB'] },
        group_frames: { type: 'boolean' }
      },
      required: ['mode'],
      additionalProperties: false
    },
    write: true,
    hub: true
  },
  {
    name: 'create_frame',
    title: 'Create a frame',
    description: 'A titled frame around the given node ids (they move into it), or at a rectangle. Frames are PDF pages and presentation slides.',
    inputSchema: { type: 'object', properties: { board_id: boardId, title: str, ids: { type: 'array', items: str }, x: num, y: num, w: num, h: num }, required: ['title'], additionalProperties: false },
    write: true,
    hub: true
  },
  {
    name: 'comment',
    title: 'Comment',
    description: 'Replies to a thread (thread_id), or starts one on a node (node_id) or at a board point (x, y).',
    inputSchema: { type: 'object', properties: { board_id: boardId, text: str, thread_id: str, node_id: str, x: num, y: num }, required: ['text'], additionalProperties: false },
    write: true,
    hub: true
  },
  {
    name: 'resolve_thread',
    title: 'Resolve a thread',
    description: 'Marks a comment thread resolved.',
    inputSchema: { type: 'object', properties: { board_id: boardId, thread_id: str }, required: ['thread_id'], additionalProperties: false },
    write: true,
    hub: true
  },
  {
    name: 'open_board',
    title: 'Show a board',
    description: 'Moves the user\'s view to a board (and a node). Only when the user asks to be shown something.',
    inputSchema: { type: 'object', properties: { board_id: str, node_id: str }, required: ['board_id'], additionalProperties: false },
    write: false,
    hub: false
  }
]

/** Board tools, then the roadmap tools and distribution kits (one MCP server serves them all). */
export const TOOLS: ToolDef[] = [...BOARD_TOOLS, ...ROADMAP_TOOLS, ...KIT_TOOLS]

export const TOOL_BY_NAME = new Map(TOOLS.map((t) => [t.name, t]))

/** The MCP server's name in initialize, agent-tools.json and agent-tools.default.json. */
export const MCP_SERVER_NAME = 'roadworks'

export const MCP_INSTRUCTIONS =
  'RoadWorks is a desktop whiteboard. Call get_context first. Coordinates are board pixels (x right, y down); cards are typically 200-480 wide. ' +
  'Build on what is there: read_board before editing, place new work to the right of existing content, group related cards in frames, and call render to check the result. ' +
  'Everything you change is one undo step for the user.' +
  ROADMAP_INSTRUCTIONS +
  ' Each roadmap project can have a distribution kit (get_kit, update_kit): release texts, a Discord post and showcase pictures built from your own screenshots.'
