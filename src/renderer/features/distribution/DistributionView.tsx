import { Fragment, useEffect, useMemo, useState } from 'react'
import { zipSync, strToU8 } from 'fflate'
import { Copy, Download, Film, Image as ImageIcon, LayoutDashboard, Megaphone, Package, Plus, RefreshCw, Send, Wand2, X } from 'lucide-react'
import {
  KIT_OUTPUTS,
  SHOWCASE_LAYOUTS,
  SHOWCASE_SIZES,
  TONES,
  discordPayload,
  draftTexts,
  roadmapDrafts,
  workshopText,
  type Kit,
  type KitMedia,
  type KitOutput,
  type ShowcaseLayout,
  type ShowcaseSize,
  type Tone
} from '@shared/distribution'
import { groupsOf, projectsIn, type RoadmapDoc } from '@shared/roadmap/model'
import { Modal, confirmDialog, promptText } from '../../ui/dialogs'
import { notify } from '../../store/notices'
import { useRoadmap } from '../roadmap/store'
import { boardsWithMedia, mediaFromAssets, mediaFromBoard, useKit, useKitProject, withMedia } from './kit'
import { usePaneShown } from '../../ui/pages'
import { canvasPng, drawShowcase, makeGif, mediaBytes, mediaUrl } from './compose'
import './distribution.css'

const clean = (e: unknown): string => String((e as Error)?.message ?? e).replace(/^Error invoking remote method '[^']+': (\w*Error: )?/, '')
const OUTPUT_LABEL: Record<KitOutput, string> = { discord: 'Discord post', showcase: 'Showcase images', gif: 'GIF', info: 'Mod info' }
const TONE_LABEL: Record<Tone, string> = { plain: 'Plain', hype: 'Excited', formal: 'Formal' }
const LAYOUT_LABEL: Record<ShowcaseLayout, string> = { hero: 'Hero', grid: 'Grid', pair: 'Before / after', feature: 'Feature list' }
type Tab = 'pictures' | KitOutput

const safe = (s: string): string => s.replace(/[<>:"/\\|?*\u0000-\u001f]+/g, '').replace(/\s+/g, ' ').trim().slice(0, 60) || 'kit'

async function saveFile(name: string, ext: string, bytes: Uint8Array, label: string): Promise<void> {
  const path = await window.pb.app.saveDialog(name, [{ name: label, extensions: [ext] }])
  if (!path) return
  await window.pb.file.writeBytes(path, bytes)
  notify('ok', `Saved ${name}.`, { label: 'Show file', run: () => void window.pb.app.showItemInFolder(path) })
}

/** Something RoadWorks made (a showcase image, a GIF) back into the kit, so the Discord post can use it. */
async function addMade(kit: Kit, update: (p: Record<string, unknown>) => void, bytes: Uint8Array, name: string): Promise<void> {
  const a = await window.pb.asset.importBytes(bytes, name)
  update({ media: withMedia(kit, mediaFromAssets([a], 'Made in RoadWorks')) })
  notify('ok', `Added ${name} to the kit's pictures.`)
}

function Field({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }): JSX.Element {
  return (
    <label className="rm-field">
      <span>{label}</span>
      {children}
      {hint && <small className="rm-meta">{hint}</small>}
    </label>
  )
}

function Thumb({ m, onClick, active }: { m: KitMedia; onClick?(e: React.MouseEvent<HTMLElement>): void; active?: boolean }): JSX.Element {
  return (
    <span className={`dk-thumb ${active ? 'on' : ''} ${onClick ? 'click' : ''}`} onClick={onClick} title={m.caption || m.name}>
      {m.kind === 'video' ? <video src={mediaUrl(m)} muted preload="metadata" /> : <img src={mediaUrl(m)} alt={m.caption || m.name} draggable={false} />}
      {m.kind === 'video' && <Film size={14} className="dk-badge" />}
    </span>
  )
}

/** Picks media from the kit, in order (click to add, click again to remove). */
function MediaOrder({ kit, chosen, kind, max, onChange }: { kit: Kit; chosen: string[]; kind: 'image' | 'video' | 'any'; max: number; onChange(ids: string[]): void }): JSX.Element {
  const list = kit.media.filter((m) => kind === 'any' || m.kind === kind)
  if (!list.length) return <p className="rm-meta">No {kind === 'video' ? 'clips' : 'pictures'} in the kit yet. Add some on the Pictures tab.</p>
  return (
    <div className="dk-pick">
      {list.map((m) => {
        const i = chosen.indexOf(m.id)
        return (
          <span key={m.id} className="dk-pick-item">
            <Thumb m={m} active={i >= 0} onClick={() => onChange(i >= 0 ? chosen.filter((x) => x !== m.id) : chosen.length < max ? [...chosen, m.id] : chosen)} />
            {i >= 0 && <span className="dk-order">{i + 1}</span>}
          </span>
        )
      })}
    </div>
  )
}

// ------------------------------------------------------------------ setup walkthrough

function SetupWizard({ kit, doc, update, onClose }: { kit: Kit; doc: RoadmapDoc; update(p: Record<string, unknown>): void; onClose(): void }): JSX.Element {
  const p = doc.projects[kit.project]
  const linked = useMemo(() => new Set(Object.values(doc.items).filter((i) => i?.project === kit.project && i.board).map((i) => i.board!)), [doc, kit.project])
  const boards = useMemo(() => boardsWithMedia(p?.boardId, linked), [p?.boardId, linked])
  const lastHistory = Object.values(doc.phases)
    .filter((ph) => ph?.project === kit.project && !ph.future)
    .sort((a, b) => b.order - a.order)[0]
  const [step, setStep] = useState(0)
  const [version, setVersion] = useState(kit.version)
  const [since, setSince] = useState(kit.setup.since ? kit.setup.since.slice(0, 10) : '')
  const [outputs, setOutputs] = useState<KitOutput[]>(kit.setup.outputs)
  const [tone, setTone] = useState<Tone>(kit.setup.tone)
  const [audience, setAudience] = useState(kit.setup.audience)
  const [picked, setPicked] = useState<Set<string>>(new Set(boards.filter((b) => b.related).map((b) => b.id)))
  const [files, setFiles] = useState<KitMedia[]>([])
  const [accent, setAccent] = useState(kit.setup.accent)
  const [logo, setLogo] = useState(kit.showcase.logo)
  const drafts = roadmapDrafts(doc, kit.project, since ? new Date(since).toISOString() : '')
  const addFiles = async (): Promise<void> => {
    const paths = await window.pb.app.pickFiles([{ name: 'Screenshots and clips', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'mp4', 'webm', 'mov', 'm4v'] }], true)
    if (!paths.length) return
    try {
      setFiles([...files, ...mediaFromAssets(await window.pb.asset.importPaths(paths), 'Testing screenshot')])
    } catch (e) {
      notify('warn', clean(e))
    }
  }
  const finish = (): void => {
    const gathered = [...[...picked].flatMap((id) => mediaFromBoard(id)), ...files]
    const media = withMedia(kit, gathered)
    const images = media.filter((m) => m.kind === 'image').map((m) => m.id)
    const base: Kit = {
      ...kit,
      version,
      media,
      setup: { ...kit.setup, outputs, tone, audience, since: since ? new Date(since).toISOString() : '', accent, done: true },
      showcase: { ...kit.showcase, logo, images: kit.showcase.images.length ? kit.showcase.images : images.slice(0, 4) },
      gif: { ...kit.gif, frames: kit.gif.frames.length ? kit.gif.frames : images.slice(0, 8) },
      discord: { ...kit.discord, color: accent, image: kit.discord.image ?? images[0] ?? null }
    }
    const texts = draftTexts(base, { name: p?.name ?? kit.project, desc: p?.desc ?? '' }, drafts)
    update({ version, media, setup: base.setup, showcase: { ...base.showcase, ...texts.showcase }, gif: base.gif, info: texts.info, discord: { ...base.discord, ...texts.discord } })
    notify('ok', 'Your kit is set up with first drafts. Edit anything, or ask your agent to polish it.')
    onClose()
  }
  const steps = ['The release', 'What to make', 'What to pull in', 'The look']
  return (
    <Modal title={`Set up a release kit for ${p?.name ?? kit.project}`} onClose={onClose} wide>
      <div className="rm-form">
        <ol className="tpl-steps">
          {steps.map((s, i) => (
            <li key={s} className={i === step ? 'on' : i < step ? 'done' : ''}>
              {s}
            </li>
          ))}
        </ol>
        {step === 0 && (
          <>
            <Field label="Version" hint="Shown on the post and pictures. Leave empty if you don't number releases.">
              <input autoFocus maxLength={40} placeholder="1.2.0" value={version} onChange={(e) => setVersion(e.target.value)} />
            </Field>
            <Field label="Last release" hint={`The changelog lists cards finished since this day. ${drafts.changelog.length} card${drafts.changelog.length === 1 ? '' : 's'} so far${lastHistory ? ` (latest history phase: ${lastHistory.when || lastHistory.name})` : ''}.`}>
              <input type="date" value={since} onChange={(e) => setSince(e.target.value)} />
            </Field>
          </>
        )}
        {step === 1 && (
          <>
            <div className="rm-field">
              <span>What do you want to hand out?</span>
              <div className="dk-checks">
                {KIT_OUTPUTS.map((o) => (
                  <label key={o}>
                    <input type="checkbox" checked={outputs.includes(o)} onChange={(e) => setOutputs(e.target.checked ? KIT_OUTPUTS.filter((x) => x === o || outputs.includes(x)) : outputs.filter((x) => x !== o))} />{' '}
                    {OUTPUT_LABEL[o]}
                  </label>
                ))}
              </div>
            </div>
            <div className="rm-field">
              <span>Voice</span>
              <div className="pb-seg">
                {TONES.map((t) => (
                  <button key={t} type="button" className={tone === t ? 'on' : ''} onClick={() => setTone(t)}>
                    {TONE_LABEL[t]}
                  </button>
                ))}
              </div>
            </div>
            <Field label="Who it's for (optional)" hint="Helps your agent write for them, e.g. 'Reforger milsim units', 'our Discord'.">
              <input maxLength={200} value={audience} onChange={(e) => setAudience(e.target.value)} />
            </Field>
          </>
        )}
        {step === 2 && (
          <>
            <p className="rm-meta">
              From the roadmap: {drafts.changelog.length} finished card{drafts.changelog.length === 1 ? '' : 's'} become the changelog and feature list. Pick the boards whose pictures and clips to bring in (the
              project's own boards are ticked), and add testing screenshots or clips from disk.
            </p>
            <div className="dk-boards">
              {boards.map((b) => (
                <label key={b.id}>
                  <input
                    type="checkbox"
                    checked={picked.has(b.id)}
                    onChange={(e) => {
                      const n = new Set(picked)
                      if (e.target.checked) n.add(b.id)
                      else n.delete(b.id)
                      setPicked(n)
                    }}
                  />{' '}
                  <LayoutDashboard size={13} /> {b.title} <span className="rm-meta">· {b.count}</span>
                </label>
              ))}
              {!boards.length && <p className="rm-meta">No board holds pictures yet.</p>}
            </div>
            <div className="rm-folder-row">
              <button type="button" className="pb-btn small" onClick={() => void addFiles()}>
                <Plus size={13} /> Add screenshots or clips…
              </button>
              {files.length > 0 && <span className="rm-meta">{files.length} file{files.length === 1 ? '' : 's'} added</span>}
            </div>
          </>
        )}
        {step === 3 && (
          <>
            <Field label="Accent colour" hint="Used for the Discord post's edge and the showcase pictures.">
              <input type="color" value={accent} onChange={(e) => setAccent(e.target.value)} />
            </Field>
            <label className="pb-field">
              <span>Put the roadmap's logo on showcase pictures</span>
              <input type="checkbox" checked={logo} onChange={(e) => setLogo(e.target.checked)} />
            </label>
          </>
        )}
        <div className="pb-modal-actions rm-actions">
          {step > 0 && (
            <button type="button" onClick={() => setStep(step - 1)}>
              Back
            </button>
          )}
          <span className="rm-spacer" />
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          {step < steps.length - 1 ? (
            <button type="button" className="primary" disabled={step === 1 && !outputs.length} onClick={() => setStep(step + 1)}>
              Next
            </button>
          ) : (
            <button type="button" className="primary" onClick={finish}>
              Make first drafts
            </button>
          )}
        </div>
      </div>
    </Modal>
  )
}

// ------------------------------------------------------------------ tabs

function PicturesTab({ kit, doc, update }: { kit: Kit; doc: RoadmapDoc; update(p: Record<string, unknown>): void }): JSX.Element {
  const [fromBoards, setFromBoards] = useState(false)
  const p = doc.projects[kit.project]
  const linked = new Set(Object.values(doc.items).filter((i) => i?.project === kit.project && i.board).map((i) => i.board!))
  const setMedia = (media: KitMedia[]): void => update({ media })
  return (
    <div className="dk-pane">
      <div className="rm-folder-row">
        <button className="pb-btn small" onClick={() => setFromBoards(true)}>
          <LayoutDashboard size={13} /> From boards…
        </button>
        <button
          className="pb-btn small"
          onClick={async () => {
            const paths = await window.pb.app.pickFiles([{ name: 'Screenshots and clips', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'mp4', 'webm', 'mov', 'm4v'] }], true)
            if (paths.length) update({ media: withMedia(kit, mediaFromAssets(await window.pb.asset.importPaths(paths), 'Testing screenshot')) })
          }}
        >
          <Plus size={13} /> Screenshots or clips…
        </button>
        <span className="rm-meta">These are the only pictures the kit (and any agent) can use.</span>
      </div>
      <div className="dk-media">
        {kit.media.map((m, i) => (
          <figure key={m.id} className="dk-media-item">
            <Thumb m={m} />
            <input placeholder="Caption" maxLength={300} value={m.caption} onChange={(e) => setMedia(kit.media.map((x, j) => (j === i ? { ...x, caption: e.target.value } : x)))} />
            <figcaption className="rm-meta">{m.source}</figcaption>
            <button className="dk-remove" aria-label={`Remove ${m.name}`} onClick={() => setMedia(kit.media.filter((x) => x.id !== m.id))}>
              <X size={12} />
            </button>
          </figure>
        ))}
        {!kit.media.length && <p className="rm-meta">No pictures yet.</p>}
      </div>
      {fromBoards && (
        <Modal title="Pictures from boards" onClose={() => setFromBoards(false)}>
          <div className="dk-boards">
            {boardsWithMedia(p?.boardId, linked).map((b) => (
              <button
                key={b.id}
                className="pb-btn small"
                onClick={() => {
                  update({ media: withMedia(kit, mediaFromBoard(b.id)) })
                  notify('ok', `Added the pictures from “${b.title}”.`)
                }}
              >
                <LayoutDashboard size={13} /> {b.title} · {b.count}
              </button>
            ))}
          </div>
        </Modal>
      )}
    </div>
  )
}

function InfoTab({ kit, doc, update }: { kit: Kit; doc: RoadmapDoc; update(p: Record<string, unknown>): void }): JSX.Element {
  const p = doc.projects[kit.project]
  const info = (patch: Partial<Kit['info']>): void => update({ info: patch })
  const text = workshopText(kit, p?.name ?? kit.project)
  return (
    <div className="dk-pane dk-two">
      <div className="rm-form">
        <Field label="Tagline">
          <input maxLength={200} value={kit.info.tagline} onChange={(e) => info({ tagline: e.target.value })} />
        </Field>
        <Field label="Description">
          <textarea rows={5} maxLength={6000} value={kit.info.description} onChange={(e) => info({ description: e.target.value })} />
        </Field>
        <Field label="Features (one per line)">
          <textarea rows={5} value={kit.info.features.join('\n')} onChange={(e) => info({ features: e.target.value.split('\n') })} />
        </Field>
        <div className="rm-field">
          <span>
            Changelog (one per line){' '}
            <button
              type="button"
              className="rm-link"
              title="Replace with the cards finished since the last release"
              onClick={() => info({ changelog: roadmapDrafts(doc, kit.project, kit.setup.since).changelog })}
            >
              <RefreshCw size={11} /> From the roadmap
            </button>
          </span>
          <textarea rows={6} value={kit.info.changelog.join('\n')} onChange={(e) => info({ changelog: e.target.value.split('\n') })} />
        </div>
        <Field label="Requirements">
          <textarea rows={2} maxLength={1000} value={kit.info.requirements} onChange={(e) => info({ requirements: e.target.value })} />
        </Field>
        <Field label="Credits">
          <textarea rows={2} maxLength={1000} value={kit.info.credits} onChange={(e) => info({ credits: e.target.value })} />
        </Field>
      </div>
      <div className="dk-preview">
        <div className="rm-folder-row">
          <b>Workshop / forum text</b>
          <button className="pb-btn small" onClick={() => void navigator.clipboard.writeText(text).then(() => notify('ok', 'Copied.'))}>
            <Copy size={13} /> Copy
          </button>
        </div>
        <pre className="dk-text">{text}</pre>
      </div>
    </div>
  )
}

/** Discord's own look, close enough to judge the post before it goes out. */
function DiscordPreview({ kit }: { kit: Kit }): JSX.Element {
  const d = kit.discord
  const media = (id: string | null): KitMedia | undefined => (id ? kit.media.find((m) => m.id === id) : undefined)
  const img = media(d.image)
  const thumb = media(d.thumbnail)
  const md = (s: string): React.ReactNode =>
    s.split('\n').map((line, i) => (
      <Fragment key={i}>
        {i > 0 && <br />}
        {line.split(/(\*\*[^*]+\*\*)/g).map((part, j) => (/^\*\*[^*]+\*\*$/.test(part) ? <b key={j}>{part.slice(2, -2)}</b> : part))}
      </Fragment>
    ))
  return (
    <div className="dc">
      <div className="dc-head">
        <span className="dc-avatar" />
        <b>{d.username || 'Webhook'}</b> <span className="dc-bot">APP</span>
      </div>
      {d.content && <div className="dc-content">{md(d.content)}</div>}
      <div className="dc-embed" style={{ borderLeftColor: d.color }}>
        <div className="dc-embed-body">
          {d.title && <div className="dc-title">{d.title}</div>}
          {d.description && <div className="dc-desc">{md(d.description)}</div>}
          {d.fields.length > 0 && (
            <div className="dc-fields">
              {d.fields.map((f, i) => (
                <div key={i} className={`dc-field ${f.inline ? 'inline' : ''}`}>
                  <b>{f.name}</b>
                  <div>{md(f.value)}</div>
                </div>
              ))}
            </div>
          )}
          {img && <img className="dc-image" src={mediaUrl(img)} alt="" />}
          {d.footer && <div className="dc-footer">{d.footer}</div>}
        </div>
        {thumb && <img className="dc-thumb" src={mediaUrl(thumb)} alt="" />}
      </div>
    </div>
  )
}

function DiscordTab({ kit, update, flush }: { kit: Kit; update(p: Record<string, unknown>): void; flush(): Promise<Kit | null> }): JSX.Element {
  const d = kit.discord
  const set = (patch: Partial<Kit['discord']>): void => update({ discord: patch })
  const [hook, setHook] = useState<boolean | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => void window.pb.dist.hasWebhook(kit.project).then(setHook), [kit.project])
  const images = kit.media.filter((m) => m.kind === 'image')
  const pick = (value: string | null, onPick: (v: string | null) => void): JSX.Element => (
    <select value={value ?? ''} onChange={(e) => onPick(e.target.value || null)}>
      <option value="">None</option>
      {images.map((m) => (
        <option key={m.id} value={m.id}>
          {m.caption || m.name}
        </option>
      ))}
    </select>
  )
  /** The post as Discord gets it, with the chosen pictures attached under stable names. */
  const build = async (k: Kit): Promise<{ payload: Record<string, unknown>; files: { name: string; bytes: Uint8Array }[] }> => {
    const ids = [k.discord.image, k.discord.thumbnail].filter((x, i, a): x is string => !!x && a.indexOf(x) === i)
    const name = (id: string): string => {
      const m = k.media.find((x) => x.id === id)!
      return `${ids.indexOf(id) + 1}-${safe(m.name).replace(/\.[a-z0-9]+$/i, '').replace(/[^A-Za-z0-9_-]/g, '_')}.${m.asset.ext}`
    }
    const files = await Promise.all(ids.map(async (id) => ({ name: name(id), bytes: await mediaBytes(k.media.find((x) => x.id === id)!) })))
    return { payload: discordPayload(k, name), files }
  }
  const post = async (): Promise<void> => {
    if (!(await confirmDialog('Post to Discord now?', { body: 'This posts the message shown here, with its pictures, to the channel your webhook points at. Everyone in that channel will see it.', okLabel: 'Post' }))) return
    setBusy(true)
    try {
      const k = (await flush()) ?? kit
      const { payload, files } = await build(k)
      await window.pb.dist.postDiscord(k.project, payload, files)
      notify('ok', 'Posted to Discord.')
    } catch (e) {
      notify('error', clean(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="dk-pane dk-two">
      <div className="rm-form">
        <div className="rm-two">
          <Field label="Name shown">
            <input maxLength={80} placeholder="The webhook's own name" value={d.username} onChange={(e) => set({ username: e.target.value })} />
          </Field>
          <Field label="Colour">
            <input type="color" value={d.color} onChange={(e) => set({ color: e.target.value })} />
          </Field>
        </div>
        <Field label="Message above the card">
          <textarea rows={2} maxLength={2000} value={d.content} onChange={(e) => set({ content: e.target.value })} />
        </Field>
        <Field label="Title">
          <input maxLength={256} value={d.title} onChange={(e) => set({ title: e.target.value })} />
        </Field>
        <Field label="Text (Discord Markdown)">
          <textarea rows={6} maxLength={4096} value={d.description} onChange={(e) => set({ description: e.target.value })} />
        </Field>
        <Field label="Link (title opens it)">
          <input maxLength={500} placeholder="https://reforger.armaplatform.com/workshop/…" value={d.url} onChange={(e) => set({ url: e.target.value })} />
        </Field>
        <div className="rm-field">
          <span>Fields</span>
          {d.fields.map((f, i) => (
            <div key={i} className="dk-field-row">
              <input placeholder="Name" maxLength={256} value={f.name} onChange={(e) => set({ fields: d.fields.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) })} />
              <input placeholder="Value" maxLength={1024} value={f.value} onChange={(e) => set({ fields: d.fields.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)) })} />
              <label title="Side by side with the next field">
                <input type="checkbox" checked={f.inline} onChange={(e) => set({ fields: d.fields.map((x, j) => (j === i ? { ...x, inline: e.target.checked } : x)) })} /> inline
              </label>
              <button className="pb-btn small ghost" aria-label="Remove field" onClick={() => set({ fields: d.fields.filter((_, j) => j !== i) })}>
                <X size={12} />
              </button>
            </div>
          ))}
          <div>
            <button className="pb-btn small ghost" disabled={d.fields.length >= 25} onClick={() => set({ fields: [...d.fields, { name: '', value: '', inline: true }] })}>
              <Plus size={12} /> Field
            </button>
          </div>
        </div>
        <div className="rm-two">
          <Field label="Big picture">{pick(d.image, (v) => set({ image: v }))}</Field>
          <Field label="Corner picture">{pick(d.thumbnail, (v) => set({ thumbnail: v }))}</Field>
        </div>
        <Field label="Footer">
          <input maxLength={2048} value={d.footer} onChange={(e) => set({ footer: e.target.value })} />
        </Field>
        <div className="rm-field">
          <span>Webhook</span>
          <div className="rm-folder-row">
            <span className="rm-meta">{hook ? 'Saved (encrypted on this PC).' : 'None yet. In Discord: channel settings → Integrations → Webhooks → Copy URL.'}</span>
            <button
              className="pb-btn small"
              onClick={async () => {
                const url = await promptText('Discord webhook', { label: 'Paste the webhook URL for this project', placeholder: 'https://discord.com/api/webhooks/…', okLabel: 'Save' })
                if (!url) return
                try {
                  await window.pb.dist.setWebhook(kit.project, url)
                  setHook(true)
                  notify('ok', 'Webhook saved.')
                } catch (e) {
                  notify('warn', clean(e))
                }
              }}
            >
              {hook ? 'Change' : 'Add webhook'}
            </button>
            {hook && (
              <button className="pb-btn small ghost" onClick={() => void window.pb.dist.setWebhook(kit.project, null).then(() => setHook(false))}>
                Remove
              </button>
            )}
          </div>
        </div>
      </div>
      <div className="dk-preview">
        <DiscordPreview kit={kit} />
        <div className="rm-folder-row">
          <button
            className="pb-btn small"
            onClick={async () => {
              const { payload } = await build(kit)
              await navigator.clipboard.writeText(JSON.stringify(payload, null, 2))
              notify('ok', 'Copied the post as JSON (for bots or other webhook tools).')
            }}
          >
            <Copy size={13} /> Copy JSON
          </button>
          <button className="pb-btn small primary" disabled={!hook || busy} title={hook ? 'Post to the webhook channel' : 'Add a webhook first'} onClick={() => void post()}>
            <Send size={13} /> Post to Discord
          </button>
        </div>
      </div>
    </div>
  )
}

function ShowcaseTab({ kit, logo, update }: { kit: Kit; logo: string | null; update(p: Record<string, unknown>): void }): JSX.Element {
  const sc = kit.showcase
  const set = (patch: Partial<Kit['showcase']>): void => update({ showcase: patch })
  const [src, setSrc] = useState<string | null>(null)
  const [focusOn, setFocusOn] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    const t = setTimeout(() => {
      drawShowcase(kit, logo)
        .then((c) => live && setSrc(c.toDataURL('image/jpeg', 0.85)))
        .catch((e) => notify('warn', clean(e)))
    }, 250)
    return () => {
      live = false
      clearTimeout(t)
    }
  }, [JSON.stringify(sc), kit.setup.accent, JSON.stringify(kit.media), JSON.stringify(kit.info.features), logo])
  const exportPng = async (add: boolean): Promise<void> => {
    try {
      const bytes = await canvasPng(await drawShowcase(kit, logo))
      const name = `${safe(sc.title || kit.project)} ${sc.layout} ${sc.size}.png`
      if (add) await addMade(kit, update, bytes, name)
      else await saveFile(name, 'png', bytes, 'PNG image')
    } catch (e) {
      notify('error', clean(e))
    }
  }
  const focusMedia = focusOn ? kit.media.find((m) => m.id === focusOn) : undefined
  return (
    <div className="dk-pane dk-two">
      <div className="rm-form">
        <div className="rm-field">
          <span>Layout</span>
          <div className="pb-seg">
            {SHOWCASE_LAYOUTS.map((l) => (
              <button key={l} type="button" className={sc.layout === l ? 'on' : ''} onClick={() => set({ layout: l })}>
                {LAYOUT_LABEL[l]}
              </button>
            ))}
          </div>
        </div>
        <div className="rm-two">
          <Field label="Size">
            <select value={sc.size} onChange={(e) => set({ size: e.target.value as ShowcaseSize })}>
              {(Object.keys(SHOWCASE_SIZES) as ShowcaseSize[]).map((s) => (
                <option key={s} value={s}>
                  {SHOWCASE_SIZES[s].label} ({SHOWCASE_SIZES[s].w}×{SHOWCASE_SIZES[s].h})
                </option>
              ))}
            </select>
          </Field>
          <div className="rm-field">
            <span>Look</span>
            <label>
              <input type="checkbox" checked={sc.dark} onChange={(e) => set({ dark: e.target.checked })} /> Dark
            </label>
            <label>
              <input type="checkbox" checked={sc.logo} onChange={(e) => set({ logo: e.target.checked })} /> Roadmap logo
            </label>
          </div>
        </div>
        <Field label="Title">
          <input maxLength={120} value={sc.title} onChange={(e) => set({ title: e.target.value })} />
        </Field>
        <Field label="Subtitle">
          <input maxLength={200} value={sc.subtitle} onChange={(e) => set({ subtitle: e.target.value })} />
        </Field>
        <div className="rm-field">
          <span>Pictures, in order</span>
          <MediaOrder kit={kit} chosen={sc.images} kind="image" max={sc.layout === 'grid' ? 4 : sc.layout === 'pair' ? 2 : 1} onChange={(images) => set({ images })} />
        </div>
        {sc.images.length > 0 && (
          <div className="rm-field">
            <span>Keep in view (click a picture, then the spot that must not be cropped)</span>
            <div className="dk-pick">
              {sc.images.map((id) => {
                const m = kit.media.find((x) => x.id === id)
                return m ? <Thumb key={id} m={m} active={focusOn === id} onClick={() => setFocusOn(focusOn === id ? null : id)} /> : null
              })}
            </div>
            {focusMedia && (
              <div
                className="dk-focus"
                onClick={(e) => {
                  const r = e.currentTarget.getBoundingClientRect()
                  set({ focus: { ...sc.focus, [focusMedia.id]: { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height } } })
                }}
              >
                <img src={mediaUrl(focusMedia)} alt="" draggable={false} />
                {sc.focus[focusMedia.id] && <span className="dk-focus-dot" style={{ left: `${sc.focus[focusMedia.id].x * 100}%`, top: `${sc.focus[focusMedia.id].y * 100}%` }} />}
              </div>
            )}
          </div>
        )}
      </div>
      <div className="dk-preview">
        <div className="dk-canvas">{src ? <img src={src} alt="Showcase preview" /> : <ImageIcon size={32} className="tpl-loading" />}</div>
        <div className="rm-folder-row">
          <button className="pb-btn small" onClick={() => void exportPng(false)}>
            <Download size={13} /> Save PNG
          </button>
          <button className="pb-btn small" title="So the Discord post can use it" onClick={() => void exportPng(true)}>
            <Plus size={13} /> Add to kit pictures
          </button>
        </div>
      </div>
    </div>
  )
}

function GifTab({ kit, update }: { kit: Kit; update(p: Record<string, unknown>): void }): JSX.Element {
  const gif = kit.gif
  const set = (patch: Partial<Kit['gif']>): void => update({ gif: patch })
  const [mode, setMode] = useState<'pictures' | 'clip'>(gif.clip ? 'clip' : 'pictures')
  const [busy, setBusy] = useState<number | null>(null)
  const [made, setMade] = useState<{ url: string; bytes: Uint8Array } | null>(null)
  const clips = kit.media.filter((m) => m.kind === 'video')
  useEffect(
    () => () => {
      if (made) URL.revokeObjectURL(made.url)
    },
    [made]
  )
  const make = async (): Promise<void> => {
    setBusy(0)
    try {
      const bytes = await makeGif(mode === 'clip' ? kit : { ...kit, gif: { ...gif, clip: null } }, (p) => setBusy(p))
      setMade({ url: URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: 'image/gif' })), bytes })
    } catch (e) {
      notify('error', clean(e))
    } finally {
      setBusy(null)
    }
  }
  return (
    <div className="dk-pane dk-two">
      <div className="rm-form">
        <div className="pb-seg">
          <button type="button" className={mode === 'pictures' ? 'on' : ''} onClick={() => (setMode('pictures'), set({ clip: null }))}>
            Slideshow of pictures
          </button>
          <button type="button" className={mode === 'clip' ? 'on' : ''} disabled={!clips.length} onClick={() => (setMode('clip'), set({ clip: gif.clip ?? clips[0]?.id ?? null }))}>
            From a clip
          </button>
        </div>
        {mode === 'pictures' ? (
          <>
            <MediaOrder kit={kit} chosen={gif.frames} kind="image" max={60} onChange={(frames) => set({ frames })} />
            <Field label={`Each picture shows for ${(gif.frameMs / 1000).toFixed(1)} s`}>
              <input type="range" min={200} max={3000} step={100} value={gif.frameMs} onChange={(e) => set({ frameMs: Number(e.target.value) })} />
            </Field>
          </>
        ) : (
          <>
            <Field label="Clip">
              <select value={gif.clip ?? ''} onChange={(e) => set({ clip: e.target.value || null })}>
                {clips.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.caption || m.name}
                  </option>
                ))}
              </select>
            </Field>
            <div className="rm-two">
              <Field label="From (s)">
                <input type="number" min={0} step={0.1} value={gif.start} onChange={(e) => set({ start: Number(e.target.value) })} />
              </Field>
              <Field label="To (s)">
                <input type="number" min={0} step={0.1} value={gif.end} onChange={(e) => set({ end: Number(e.target.value) })} />
              </Field>
            </div>
            <Field label={`${gif.fps} frames a second`}>
              <input type="range" min={4} max={24} value={gif.fps} onChange={(e) => set({ fps: Number(e.target.value) })} />
            </Field>
          </>
        )}
        <Field label={`Width ${gif.width} px`} hint="Discord shows GIFs up to 8 MB without Nitro; keep it short and narrow.">
          <input type="range" min={240} max={960} step={40} value={gif.width} onChange={(e) => set({ width: Number(e.target.value) })} />
        </Field>
        <div>
          <button className="pb-btn primary" disabled={busy !== null} onClick={() => void make()}>
            <Wand2 size={14} /> {busy !== null ? `Making… ${Math.round(busy * 100)}%` : 'Make the GIF'}
          </button>
        </div>
      </div>
      <div className="dk-preview">
        <div className="dk-canvas">{made ? <img src={made.url} alt="GIF preview" /> : <Film size={32} className="tpl-loading" />}</div>
        {made && (
          <div className="rm-folder-row">
            <span className="rm-meta">{(made.bytes.byteLength / 1024 / 1024).toFixed(1)} MB</span>
            <button className="pb-btn small" onClick={() => void saveFile(`${safe(kit.showcase.title || kit.project)}.gif`, 'gif', made.bytes, 'GIF')}>
              <Download size={13} /> Save GIF
            </button>
            <button className="pb-btn small" onClick={() => void addMade(kit, update, made.bytes, `${safe(kit.showcase.title || kit.project)}.gif`)}>
              <Plus size={13} /> Add to kit pictures
            </button>
          </div>
        )}
      </div>
    </div>
  )
}

/** Everything in one zip: texts, the Discord post (JSON plus its pictures), the showcase image and the media. */
async function exportKit(kit: Kit, name: string, logo: string | null): Promise<void> {
  const files: Record<string, Uint8Array> = {}
  const outs = kit.setup.outputs
  if (outs.includes('info')) {
    files['info/workshop.md'] = strToU8(workshopText(kit, name))
    files['info/changelog.txt'] = strToU8(kit.info.changelog.map((l) => `- ${l}`).join('\n') + '\n')
  }
  const fileOf = new Map<string, string>()
  kit.media.forEach((m, i) => fileOf.set(m.id, `${String(i + 1).padStart(2, '0')}-${safe(m.name).replace(/\.[a-z0-9]+$/i, '').replace(/[^A-Za-z0-9_ -]/g, '_')}.${m.asset.ext}`))
  if (outs.includes('discord')) files['discord/post.json'] = strToU8(JSON.stringify(discordPayload(kit, (id) => fileOf.get(id) ?? id), null, 2))
  if (outs.includes('showcase')) files[`showcase/${kit.showcase.layout}-${kit.showcase.size}.png`] = await canvasPng(await drawShowcase(kit, logo))
  if (outs.includes('gif') && (kit.gif.clip || kit.gif.frames.length)) files['gif/release.gif'] = await makeGif(kit).catch(() => strToU8(''))
  let total = 0
  for (const m of kit.media) {
    const bytes = await mediaBytes(m).catch(() => null)
    if (!bytes || (m.kind === 'video' && total + bytes.byteLength > 200 * 1024 * 1024)) continue
    total += bytes.byteLength
    files[`media/${fileOf.get(m.id)}`] = bytes
  }
  for (const k of Object.keys(files)) if (!files[k].byteLength) delete files[k]
  await saveFile(`${safe(name)}${kit.version ? ` ${safe(kit.version)}` : ''} kit.zip`, 'zip', zipSync(files, { level: 6 }), 'Zip archive')
}

// ------------------------------------------------------------------ the view

export function DistributionView(): JSX.Element {
  const doc = useRoadmap((s) => s.roadmap?.doc ?? null)
  const projects = useMemo(() => (doc ? [...groupsOf(doc).flatMap(([g]) => projectsIn(doc, g)), ...projectsIn(doc, null)] : []), [doc])
  const project = useKitProject((s) => s.id)
  const choose = useKitProject((s) => s.choose)
  const pid = project && doc?.projects[project] ? project : projects[0]?.[0] ?? null
  const { kit, update, flush } = useKit(pid)
  const [tab, setTab] = useState<Tab>('pictures')
  const [wizard, setWizard] = useState(false)
  const [exporting, setExporting] = useState(false)
  const showKits = usePaneShown('distribution', 'kits')
  const showKit = usePaneShown('distribution', 'kit')
  // Only a logo the user set on the roadmap goes on showcase pictures; without one they get none.
  const logo = doc?.logo || null
  const kits = showKits && (
    <section className="pane side" data-pane="kits" aria-label="Kits">
      <div className="pane-head">
        <span className="title">Kits</span>
        <span className="badge">{projects.length}</span>
      </div>
      <div className="pane-body pad">
        {!projects.length && <p className="rm-meta">No roadmap projects yet.</p>}
        <div className="rows">
          {projects.map(([id, pr]) => (
            <button key={id} type="button" className={`rowbtn ${id === pid ? 'lit' : ''}`} data-kit={id} title={pr.name} onClick={() => choose(id)}>
              <span className="dk-label">{pr.label || id.toUpperCase()}</span>
              <span className="grow">{pr.name}</span>
            </button>
          ))}
        </div>
      </div>
    </section>
  )
  if (!doc || !projects.length)
    return (
      <>
        {kits}
        {showKit && (
          <section className="pane grow dk-view" data-pane="kit" aria-label="Release kit">
            <div className="pane-head">
              <span className="title">Release kit</span>
            </div>
            <div className="pane-body pad">
              <p className="rm-meta">Release kits are made per roadmap project. Add a project on the Roadmap first.</p>
            </div>
          </section>
        )}
      </>
    )
  const p = pid ? doc.projects[pid] : null
  const tabs: Tab[] = ['pictures', ...(kit?.setup.outputs ?? KIT_OUTPUTS)]
  const label: Record<Tab, JSX.Element> = {
    pictures: (
      <>
        <ImageIcon size={14} /> Pictures {kit ? `(${kit.media.length})` : ''}
      </>
    ),
    info: (
      <>
        <Package size={14} /> Mod info
      </>
    ),
    discord: (
      <>
        <Megaphone size={14} /> Discord post
      </>
    ),
    showcase: (
      <>
        <ImageIcon size={14} /> Showcase
      </>
    ),
    gif: (
      <>
        <Film size={14} /> GIF
      </>
    )
  }
  const shown = tabs.includes(tab) ? tab : 'pictures'
  return (
    <>
      {kits}
      {showKit && (
        <section className="pane grow dk-view" data-pane="kit" aria-label="Release kit">
          <header className="pane-head dk-head">
            <span className="title">Release kit</span>
            <span className="badge" title={p?.name}>
              {(p?.label || (pid ?? '').toUpperCase()) + ' · ' + (p?.name ?? '')}
            </span>
            {kit && (
              <input className="field mono dk-version" maxLength={40} placeholder="Version" value={kit.version} onChange={(e) => update({ version: e.target.value })} aria-label="Version" />
            )}
            <span className="grow" />
            {kit && (
              <>
                <button className="btn sm outline" onClick={() => setWizard(true)}>
                  <Wand2 size={13} /> {kit.setup.done ? 'Set up again' : 'Set up'}
                </button>
                <button
                  className="btn sm primary"
                  disabled={exporting}
                  onClick={async () => {
                    setExporting(true)
                    try {
                      await exportKit((await flush()) ?? kit, p?.name ?? kit.project, logo)
                    } catch (e) {
                      notify('error', clean(e))
                    } finally {
                      setExporting(false)
                    }
                  }}
                >
                  <Download size={13} /> {exporting ? 'Exporting…' : 'Export kit'}
                </button>
              </>
            )}
          </header>
          {!kit ? (
            <p className="rm-meta dk-pad">Loading…</p>
          ) : !kit.setup.done ? (
            <div className="pane-body">
              <section className="dk-start">
                <h2>Make a release kit for {p?.name}</h2>
                <p className="rm-meta">
                  A few questions, then RoadWorks drafts the Workshop text, the changelog and a Discord post from this project's roadmap, and gathers pictures from its boards and your
                  testing screenshots. You (or your agent) polish it; nothing is posted until you press Post.
                </p>
                <button className="btn primary" onClick={() => setWizard(true)}>
                  <Wand2 size={14} /> Start
                </button>
              </section>
            </div>
          ) : (
            <>
              <nav className="ptabs dk-tabs" role="tablist">
                {tabs.map((t) => (
                  <button key={t} role="tab" aria-selected={shown === t} className={`tab ${shown === t ? 'lit on' : ''}`} onClick={() => setTab(t)}>
                    {label[t]}
                  </button>
                ))}
              </nav>
              {shown === 'pictures' && <PicturesTab kit={kit} doc={doc} update={update} />}
              {shown === 'info' && <InfoTab kit={kit} doc={doc} update={update} />}
              {shown === 'discord' && <DiscordTab kit={kit} update={update} flush={flush} />}
              {shown === 'showcase' && <ShowcaseTab kit={kit} logo={logo} update={update} />}
              {shown === 'gif' && <GifTab kit={kit} update={update} />}
            </>
          )}
        </section>
      )}
      {wizard && kit && <SetupWizard kit={kit} doc={doc} update={update} onClose={() => setWizard(false)} />}
    </>
  )
}
