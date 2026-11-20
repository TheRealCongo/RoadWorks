/**
 * Agent tools for distribution kits. Agents edit what people gathered (texts, Discord post, showcase
 * layout and picture choice, GIF settings) and check their work with render_kit. They can't post to
 * Discord (only the Post button can) and there is no tool that makes up pictures.
 */
import type { ToolDef } from './agent/tools'
import { KIT_OUTPUTS, SHOWCASE_LAYOUTS, SHOWCASE_SIZES, TONES } from './distribution'

const str = { type: 'string' }
const obj = (properties: Record<string, unknown>, required: string[] = []): Record<string, unknown> => ({ type: 'object', properties, ...(required.length ? { required } : {}), additionalProperties: false })
const tool = (name: string, title: string, description: string, inputSchema: Record<string, unknown>, write: boolean): ToolDef => ({ name, title, description, inputSchema, write, hub: false })
const project = { type: 'string', description: 'Roadmap project id (your own projects).' }

export const KIT_TOOLS: ToolDef[] = [
  tool(
    'get_kit',
    "Read a project's distribution kit",
    "Read a roadmap project's distribution kit (RoadWorks' Distribution view): its media (pictures and clips people gathered, with ids), texts (tagline, description, features, changelog, requirements, credits), Discord post, showcase image layout and GIF settings, plus what the roadmap says shipped since the kit's 'since' date. Call this before update_kit.",
    obj({ project }, ['project']),
    false
  ),
  tool(
    'update_kit',
    "Change a project's distribution kit",
    "Change parts of a kit; only the fields you give change. Write in the kit's tone. Media ids come from get_kit; you can only choose and caption media people added (add_kit_media), never invent pictures. Posting to Discord is the user's button, not yours.",
    obj(
      {
        project,
        version: str,
        setup: obj({ outputs: { type: 'array', items: { type: 'string', enum: [...KIT_OUTPUTS] } }, tone: { type: 'string', enum: [...TONES] }, audience: str, since: { type: 'string', description: 'ISO date: the last release. The changelog covers cards finished since.' }, accent: { type: 'string', description: '#rrggbb' } }),
        info: obj({ tagline: str, description: str, features: { type: 'array', items: str }, changelog: { type: 'array', items: str }, requirements: str, credits: str }),
        discord: obj({
          username: str,
          content: { type: 'string', description: 'Text above the embed (up to 2000 characters).' },
          title: str,
          description: { type: 'string', description: 'Embed text, Discord Markdown (up to 4096 characters).' },
          url: str,
          color: { type: 'string', description: '#rrggbb' },
          fields: { type: 'array', items: obj({ name: str, value: str, inline: { type: 'boolean' } }) },
          image: { type: 'string', description: 'Media id for the big picture, or "" for none.' },
          thumbnail: { type: 'string', description: 'Media id for the small corner picture.' },
          footer: str
        }),
        showcase: obj({
          layout: { type: 'string', enum: [...SHOWCASE_LAYOUTS], description: 'hero = one big picture with the title; grid = up to 4; pair = two side by side (before/after); feature = one picture with the feature list.' },
          size: { type: 'string', enum: Object.keys(SHOWCASE_SIZES) },
          title: str,
          subtitle: str,
          images: { type: 'array', items: str, description: 'Media ids, in order.' },
          focus: { type: 'object', description: 'Per media id, the point to keep in view when cropping: {"<id>": {"x": 0..1, "y": 0..1}}.' },
          logo: { type: 'boolean' },
          dark: { type: 'boolean' }
        }),
        gif: obj({ frames: { type: 'array', items: str, description: 'Picture media ids, in order (a slideshow GIF).' }, clip: { type: 'string', description: 'A video media id instead of frames.' }, start: { type: 'number' }, end: { type: 'number' }, fps: { type: 'number' }, width: { type: 'number' }, frameMs: { type: 'number' } }),
        captions: { type: 'object', description: 'Media captions: {"<media id>": "caption"}.' }
      },
      ['project']
    ),
    true
  ),
  tool(
    'add_kit_media',
    'Add board pictures to a kit',
    'Add pictures or video clips that are already on a board (testing screenshots, renders, captures) to a kit. Give a node for one picture, or only the board to add every picture and clip on it. Returns the new media ids.',
    obj({ project, board: { type: 'string', description: 'Board id (list_boards).' }, node: { type: 'string', description: 'An image or video node on that board.' } }, ['project', 'board']),
    true
  ),
  tool(
    'render_kit',
    'See a kit',
    "A picture of the kit's showcase image as it would be exported, to check layout, cropping and text.",
    obj({ project }, ['project']),
    false
  )
]

export const KIT_TOOL_NAMES = new Set(KIT_TOOLS.map((t) => t.name))
/** These two run in the window (they need boards or drawing); the rest run where the kit files are. */
export const KIT_WINDOW_TOOLS = new Set(['add_kit_media', 'render_kit'])
