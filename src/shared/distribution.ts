/**
 * Distribution kits: what you hand out about a mod release, per roadmap project. A kit holds the
 * pictures and clips people gathered (from boards, testing screenshots, files), the texts (Workshop
 * description, features, changelog drafted from the roadmap), a Discord post, a showcase image layout and
 * GIF settings. Agents edit kits; nothing here ever generates a picture. Pure: no Electron, no React.
 */
import type { RoadmapDoc } from './roadmap/model'

export const KIT_OUTPUTS = ['discord', 'showcase', 'gif', 'info'] as const
export type KitOutput = (typeof KIT_OUTPUTS)[number]
export const TONES = ['plain', 'hype', 'formal'] as const
export type Tone = (typeof TONES)[number]
export const SHOWCASE_LAYOUTS = ['hero', 'grid', 'pair', 'feature'] as const
export type ShowcaseLayout = (typeof SHOWCASE_LAYOUTS)[number]

/** Export sizes people actually post at. */
export const SHOWCASE_SIZES = {
  discord: { w: 1920, h: 1080, label: 'Discord / YouTube 16:9' },
  workshop: { w: 1280, h: 720, label: 'Workshop preview' },
  reddit: { w: 1200, h: 628, label: 'Reddit / link card' },
  square: { w: 1080, h: 1080, label: 'Square' }
} as const
export type ShowcaseSize = keyof typeof SHOWCASE_SIZES

/** One picture or clip in a kit. Files live in the workspace's assets, like any board picture. */
export interface KitMedia {
  id: string
  asset: { id: string; ext: string }
  kind: 'image' | 'video'
  name: string
  /** Where it came from: a board (with its title), a testing screenshot or a file. */
  source: string
  caption: string
}

export interface DiscordField {
  name: string
  value: string
  inline: boolean
}

export interface Kit {
  project: string
  version: string
  setup: { outputs: KitOutput[]; tone: Tone; audience: string; since: string; accent: string; done: boolean }
  media: KitMedia[]
  info: { tagline: string; description: string; features: string[]; changelog: string[]; requirements: string; credits: string }
  discord: {
    username: string
    content: string
    title: string
    description: string
    url: string
    color: string
    fields: DiscordField[]
    image: string | null
    thumbnail: string | null
    footer: string
  }
  showcase: { layout: ShowcaseLayout; size: ShowcaseSize; title: string; subtitle: string; images: string[]; focus: Record<string, { x: number; y: number }>; logo: boolean; dark: boolean }
  gif: { frames: string[]; clip: string | null; start: number; end: number; fps: number; width: number; frameMs: number }
  updatedAt: string
}

export function emptyKit(project: string, now: string): Kit {
  return {
    project,
    version: '',
    setup: { outputs: [...KIT_OUTPUTS], tone: 'plain', audience: '', since: '', accent: '#f2c14e', done: false },
    media: [],
    info: { tagline: '', description: '', features: [], changelog: [], requirements: '', credits: '' },
    discord: { username: '', content: '', title: '', description: '', url: '', color: '#f2c14e', fields: [], image: null, thumbnail: null, footer: '' },
    showcase: { layout: 'hero', size: 'discord', title: '', subtitle: '', images: [], focus: {}, logo: true, dark: true },
    gif: { frames: [], clip: null, start: 0, end: 4, fps: 12, width: 640, frameMs: 700 },
    updatedAt: now
  }
}

// ------------------------------------------------------------------ validation

const s = (v: unknown, max: number, fallback = ''): string => (typeof v === 'string' ? v.slice(0, max) : fallback)
const n = (v: unknown, min: number, max: number, fallback: number): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback)
const pickOne = <T extends string>(v: unknown, list: readonly T[], fallback: T): T => (list.includes(v as T) ? (v as T) : fallback)
const color = (v: unknown, fallback: string): string => (typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v) ? v : fallback)
const lines = (v: unknown, max: number, each: number): string[] => (Array.isArray(v) ? v.filter((x) => typeof x === 'string').map((x) => (x as string).slice(0, each)).slice(0, max) : [])

/**
 * A kit as stored: every field checked and clipped, unknown fields dropped, references to media that
 * aren't in the kit removed. Used for files read from disk and for every change (window or agent).
 */
export function cleanKit(raw: unknown, project: string, now: string): Kit {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, any>
  const base = emptyKit(project, now)
  const media: KitMedia[] = (Array.isArray(r.media) ? r.media : [])
    .filter((m: any) => m && typeof m.id === 'string' && m.asset && typeof m.asset.id === 'string' && /^[0-9a-f]{64}$/.test(m.asset.id))
    .slice(0, 200)
    .map((m: any) => ({
      id: s(m.id, 40),
      asset: { id: m.asset.id, ext: s(m.asset.ext, 8).toLowerCase().replace(/[^a-z0-9]/g, '') },
      kind: m.kind === 'video' ? 'video' : 'image',
      name: s(m.name, 120),
      source: s(m.source, 120),
      caption: s(m.caption, 300)
    }))
  const ids = new Set(media.map((m) => m.id))
  const ref = (v: unknown): string | null => (typeof v === 'string' && ids.has(v) ? v : null)
  const refs = (v: unknown, max: number): string[] => (Array.isArray(v) ? v.filter((x) => typeof x === 'string' && ids.has(x)).slice(0, max) : [])
  const setup = r.setup ?? {}
  const info = r.info ?? {}
  const d = r.discord ?? {}
  const sc = r.showcase ?? {}
  const g = r.gif ?? {}
  const focus: Record<string, { x: number; y: number }> = {}
  for (const [k, v] of Object.entries((sc.focus ?? {}) as Record<string, any>)) if (ids.has(k) && v) focus[k] = { x: n(v.x, 0, 1, 0.5), y: n(v.y, 0, 1, 0.5) }
  return {
    project,
    version: s(r.version, 40),
    setup: {
      outputs: Array.isArray(setup.outputs) ? KIT_OUTPUTS.filter((o) => setup.outputs.includes(o)) : base.setup.outputs,
      tone: pickOne(setup.tone, TONES, 'plain'),
      audience: s(setup.audience, 200),
      since: s(setup.since, 40),
      accent: color(setup.accent, base.setup.accent),
      done: setup.done === true
    },
    media,
    info: {
      tagline: s(info.tagline, 200),
      description: s(info.description, 6000),
      features: lines(info.features, 40, 300),
      changelog: lines(info.changelog, 80, 300),
      requirements: s(info.requirements, 1000),
      credits: s(info.credits, 1000)
    },
    discord: {
      username: s(d.username, 80),
      content: s(d.content, 2000),
      title: s(d.title, 256),
      description: s(d.description, 4096),
      url: typeof d.url === 'string' && /^https?:\/\/\S+$/i.test(d.url) ? d.url.slice(0, 500) : '',
      color: color(d.color, base.discord.color),
      fields: (Array.isArray(d.fields) ? d.fields : [])
        .filter((f: any) => f && typeof f.name === 'string')
        .slice(0, 25)
        .map((f: any) => ({ name: s(f.name, 256), value: s(f.value, 1024), inline: f.inline === true })),
      image: ref(d.image),
      thumbnail: ref(d.thumbnail),
      footer: s(d.footer, 2048)
    },
    showcase: {
      layout: pickOne(sc.layout, SHOWCASE_LAYOUTS, 'hero'),
      size: pickOne(sc.size, Object.keys(SHOWCASE_SIZES) as ShowcaseSize[], 'discord'),
      title: s(sc.title, 120),
      subtitle: s(sc.subtitle, 200),
      images: refs(sc.images, 6),
      focus,
      logo: sc.logo !== false,
      dark: sc.dark !== false
    },
    gif: {
      frames: refs(g.frames, 60),
      clip: ref(g.clip),
      start: n(g.start, 0, 3600, 0),
      end: n(g.end, 0, 3600, 4),
      fps: n(g.fps, 2, 30, 12),
      width: n(g.width, 160, 960, 640),
      frameMs: n(g.frameMs, 60, 5000, 700)
    },
    updatedAt: now
  }
}

/** Applies a partial change (from the window or an agent) section by section, then cleans the result. */
export function patchKit(kit: Kit, patch: Record<string, unknown>, now: string): Kit {
  const next = structuredClone(kit) as unknown as Record<string, unknown>
  for (const k of ['version', 'media'] as const) if (k in patch) next[k] = patch[k]
  for (const k of ['setup', 'info', 'discord', 'showcase', 'gif'] as const)
    if (patch[k] && typeof patch[k] === 'object') next[k] = { ...(next[k] as object), ...(patch[k] as object) }
  return cleanKit(next, kit.project, now)
}

// ------------------------------------------------------------------ drafts from the roadmap

/**
 * What the roadmap says shipped: the project's done cards changed since `since` (or all done cards), newest
 * phase last, as changelog lines; their titles double as the feature list.
 */
export function roadmapDrafts(doc: RoadmapDoc, project: string, since: string): { changelog: string[]; features: string[]; open: string[] } {
  const items = Object.values(doc.items).filter((i) => i?.project === project)
  const order = (phase: string): number => doc.phases[phase]?.order ?? 0
  const done = items.filter((i) => i.s === 'done' && (!since || (i.updatedAt ?? '') >= since)).sort((a, b) => order(a.phase) - order(b.phase) || a.order - b.order)
  return {
    changelog: done.map((i) => (i.d ? `${i.t}: ${i.d}` : i.t)),
    features: done.map((i) => i.t),
    open: items.filter((i) => i.s === 'open' || i.s === 'test').map((i) => i.t)
  }
}

const TONE_OPENERS: Record<Tone, (name: string, v: string) => string> = {
  plain: (name, v) => `${name}${v ? ` ${v}` : ''} is out.`,
  hype: (name, v) => `${name}${v ? ` ${v}` : ''} just dropped!`,
  formal: (name, v) => `We are releasing ${name}${v ? ` ${v}` : ''}.`
}

/** First drafts for an empty kit, from the roadmap and the project's own description. People edit from here. */
export function draftTexts(kit: Kit, project: { name: string; desc: string }, drafts: ReturnType<typeof roadmapDrafts>): Partial<Kit> {
  const opener = TONE_OPENERS[kit.setup.tone](project.name, kit.version)
  const changes = drafts.changelog.slice(0, 12).map((l) => `• ${l}`).join('\n')
  return {
    info: {
      ...kit.info,
      tagline: kit.info.tagline || project.desc.split(/(?<=\.)\s/)[0] || project.name,
      description: kit.info.description || project.desc,
      features: kit.info.features.length ? kit.info.features : drafts.features.slice(0, 12),
      changelog: kit.info.changelog.length ? kit.info.changelog : drafts.changelog
    },
    discord: {
      ...kit.discord,
      content: kit.discord.content || opener,
      title: kit.discord.title || `${project.name}${kit.version ? ` ${kit.version}` : ''}`,
      description: kit.discord.description || [project.desc, changes ? `**What's new**\n${changes}` : ''].filter(Boolean).join('\n\n').slice(0, 4096),
      color: kit.discord.color || kit.setup.accent
    },
    showcase: { ...kit.showcase, title: kit.showcase.title || project.name, subtitle: kit.showcase.subtitle || (kit.version ? `Version ${kit.version}` : project.desc.slice(0, 120)) }
  }
}

/** The Workshop / forum description: plain Markdown people can paste. */
export function workshopText(kit: Kit, name: string): string {
  const out: string[] = [`# ${name}${kit.version ? ` ${kit.version}` : ''}`]
  if (kit.info.tagline) out.push(`*${kit.info.tagline}*`)
  if (kit.info.description) out.push(kit.info.description)
  if (kit.info.features.length) out.push('## Features', kit.info.features.map((f) => `- ${f}`).join('\n'))
  if (kit.info.changelog.length) out.push(`## What's new${kit.version ? ` in ${kit.version}` : ''}`, kit.info.changelog.map((f) => `- ${f}`).join('\n'))
  if (kit.info.requirements) out.push('## Requirements', kit.info.requirements)
  if (kit.info.credits) out.push('## Credits', kit.info.credits)
  return out.join('\n\n') + '\n'
}

/**
 * The Discord webhook body. Pictures are uploaded with the post and referenced as attachment://<name>,
 * so the post shows your own files rather than links to a PC.
 */
export function discordPayload(kit: Kit, fileName: (mediaId: string) => string): Record<string, unknown> {
  const d = kit.discord
  const embed: Record<string, unknown> = {
    ...(d.title ? { title: d.title } : {}),
    ...(d.description ? { description: d.description } : {}),
    ...(d.url ? { url: d.url } : {}),
    color: parseInt(d.color.slice(1), 16),
    ...(d.fields.length ? { fields: d.fields.map((f) => ({ name: f.name || '​', value: f.value || '​', inline: f.inline })) } : {}),
    ...(d.image ? { image: { url: `attachment://${fileName(d.image)}` } } : {}),
    ...(d.thumbnail ? { thumbnail: { url: `attachment://${fileName(d.thumbnail)}` } } : {}),
    ...(d.footer ? { footer: { text: d.footer } } : {})
  }
  return { ...(d.username ? { username: d.username } : {}), ...(d.content ? { content: d.content } : {}), embeds: [embed], allowed_mentions: { parse: [] } }
}

/** Only Discord's own webhook addresses are accepted (a post never goes anywhere else). */
export function isDiscordWebhook(url: string): boolean {
  return /^https:\/\/(?:(?:canary|ptb)\.)?discord(?:app)?\.com\/api\/webhooks\/\d{5,30}\/[\w-]{20,200}$/.test(url.trim())
}
