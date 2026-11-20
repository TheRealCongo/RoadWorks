import { describe, expect, it } from 'vitest'
import { cleanKit, discordPayload, draftTexts, emptyKit, isDiscordWebhook, patchKit, roadmapDrafts, workshopText, type Kit } from '../../src/shared/distribution'
import { applyOp, starterRoadmap } from '../../src/shared/roadmap/model'
import { KIT_TOOLS } from '../../src/shared/distributionTools'
import { TOOL_BY_NAME } from '../../src/shared/agent/tools'

const NOW = '2026-10-15T00:00:00.000Z'
const SHA = 'a'.repeat(64)

function kitWithMedia(): Kit {
  return cleanKit(
    { media: [{ id: 'm-1', asset: { id: SHA, ext: 'PNG' }, kind: 'image', name: 'Grid.png', source: 'Board: Tests', caption: 'Grid cut' }] },
    'cdl',
    NOW
  )
}

describe('distribution kits', () => {
  it('cleans what it stores: clips text, drops bad refs and unknown fields', () => {
    const k = cleanKit(
      {
        version: '1.2.0',
        setup: { outputs: ['discord', 'nope'], tone: 'loud', accent: 'red' },
        media: [{ id: 'm-1', asset: { id: SHA, ext: 'PNG' }, name: 'x' }, { id: 'bad', asset: { id: 'not-a-hash', ext: 'png' } }],
        discord: { title: 'T'.repeat(400), image: 'm-1', thumbnail: 'gone', url: 'javascript:alert(1)', fields: [{ name: 'A', value: 'B', inline: true }] },
        showcase: { layout: 'collage', images: ['m-1', 'gone'], focus: { 'm-1': { x: 2, y: -1 }, gone: { x: 0, y: 0 } } },
        gif: { fps: 999 },
        extra: 'dropped'
      },
      'cdl',
      NOW
    )
    expect(k.setup).toMatchObject({ outputs: ['discord'], tone: 'plain', accent: '#f2c14e' })
    expect(k.media).toHaveLength(1)
    expect(k.media[0].asset.ext).toBe('png')
    expect(k.discord.title).toHaveLength(256)
    expect(k.discord).toMatchObject({ image: 'm-1', thumbnail: null, url: '' })
    expect(k.showcase).toMatchObject({ layout: 'hero', images: ['m-1'], focus: { 'm-1': { x: 1, y: 0 } } })
    expect(k.gif.fps).toBe(30)
    expect((k as unknown as Record<string, unknown>).extra).toBeUndefined()
  })

  it('merges changes section by section', () => {
    const k = patchKit(kitWithMedia(), { info: { tagline: 'Power grids' }, discord: { title: 'CDL 1.2' } }, NOW)
    const k2 = patchKit(k, { info: { features: ['Cut the grid'] } }, NOW)
    expect(k2.info).toMatchObject({ tagline: 'Power grids', features: ['Cut the grid'] })
    expect(k2.discord.title).toBe('CDL 1.2')
    // Removing a picture drops every choice that pointed at it.
    const k3 = patchKit(patchKit(k2, { discord: { image: 'm-1' }, showcase: { images: ['m-1'] } }, NOW), { media: [] }, NOW)
    expect(k3.discord.image).toBeNull()
    expect(k3.showcase.images).toEqual([])
  })

  it('drafts the changelog from cards finished since the last release', () => {
    const ctx = { now: NOW, newId: (k: 'items' | 'phases') => k }
    let doc = starterRoadmap(NOW)
    doc = applyOp(doc, 'set', 'groups', null, { name: 'Alex' }, ctx).doc
    doc = applyOp(doc, 'set', 'projects', null, { name: 'CDL', label: 'CDL', group: 'alex', desc: 'Lights that are a power grid. Cut it, restore it.' }, ctx).doc
    doc = applyOp(doc, 'set', 'phases', 'p-1', { project: 'cdl', name: 'Now', future: false }, ctx).doc
    doc = applyOp(doc, 'set', 'items', 'i-1', { phase: 'p-1', t: 'Grid cut', d: 'Breakers trip', s: 'done' }, ctx).doc
    doc = applyOp(doc, 'set', 'items', 'i-2', { phase: 'p-1', t: 'Desync', s: 'open' }, ctx).doc
    doc.items['i-3'] = { ...doc.items['i-1'], t: 'Old work', updatedAt: '2026-01-01T00:00:00.000Z' }
    const drafts = roadmapDrafts(doc, 'cdl', '2026-10-01T00:00:00.000Z')
    expect(drafts).toEqual({ changelog: ['Grid cut: Breakers trip'], features: ['Grid cut'], open: ['Desync'] })

    const kit = { ...emptyKit('cdl', NOW), version: '1.2', setup: { ...emptyKit('cdl', NOW).setup, tone: 'hype' as const } }
    const t = draftTexts(kit, { name: 'CDL', desc: doc.projects.cdl.desc! }, drafts)
    expect(t.info?.tagline).toBe('Lights that are a power grid.')
    expect(t.discord?.content).toBe('CDL 1.2 just dropped!')
    expect(t.discord?.description).toContain("**What's new**\n• Grid cut: Breakers trip")
    const filled = { ...kit, info: t.info!, discord: t.discord! }
    expect(workshopText(filled, 'CDL')).toContain("## What's new in 1.2\n\n- Grid cut: Breakers trip")
  })

  it('posts its own pictures as attachments and never pings anyone', () => {
    const k = patchKit(kitWithMedia(), { discord: { title: 'CDL', image: 'm-1', color: '#ff0000', fields: [{ name: '', value: 'x', inline: false }] } }, NOW)
    const p = discordPayload(k, () => 'grid.png') as { embeds: Record<string, unknown>[]; allowed_mentions: unknown }
    expect(p.embeds[0]).toMatchObject({ title: 'CDL', color: 0xff0000, image: { url: 'attachment://grid.png' } })
    expect((p.embeds[0].fields as { name: string }[])[0].name).toBe('​')
    expect(p.allowed_mentions).toEqual({ parse: [] })
  })

  it('only takes Discord webhook addresses', () => {
    expect(isDiscordWebhook('https://discord.com/api/webhooks/123456789012345678/abcdefghijklmnopqrstuvwxyz_-ABCDEFG')).toBe(true)
    expect(isDiscordWebhook('https://ptb.discordapp.com/api/webhooks/123456789012345678/abcdefghijklmnopqrstuvwxyz0123')).toBe(true)
    expect(isDiscordWebhook('http://discord.com/api/webhooks/123456789012345678/abcdefghijklmnopqrstuvwxyz')).toBe(false)
    expect(isDiscordWebhook('https://evil.example/api/webhooks/123456789012345678/abcdefghijklmnopqrstuvwxyz')).toBe(false)
  })

  it('offers kit tools to agents, and none of them posts or makes pictures', () => {
    for (const t of KIT_TOOLS) expect(TOOL_BY_NAME.get(t.name)).toBe(t)
    expect(KIT_TOOLS.map((t) => t.name).sort()).toEqual(['add_kit_media', 'get_kit', 'render_kit', 'update_kit'])
  })
})
