import { useEffect, useState } from 'react'
import { FolderOpen, LayoutDashboard, X } from 'lucide-react'
import { STATUSES, STATUS_LABELS, groupsOf, normalizeRepo, phasesOf, projectsIn, type RoadmapDoc, type Status } from '@shared/roadmap/model'
import type { TemplateInfo } from '@shared/api'
import { Modal, confirmDialog } from '../../ui/dialogs'
import { notify } from '../../store/notices'
import { useWorkspace } from '../../store/workspace'
import { useRoadmap } from './store'
import { savePlanBoardsNow } from './planBoards'
import { cardBoardFromTemplate, ensureProjectBoard } from './cardBoards'
import roadworksLogo from './roadworks-logo.png'

/** Shown when a roadmap has no logo of its own (and by Use default): the RoadWorks icon. */
export const DEFAULT_LOGO: string = roadworksLogo

const clean = (e: unknown): string => String((e as Error).message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')

function Field({ label, children }: { label: string; children: React.ReactNode }): JSX.Element {
  return (
    <label className="rm-field">
      <span>{label}</span>
      {children}
    </label>
  )
}

function DeleteButton({ disabled, onConfirm }: { disabled?: boolean; onConfirm(): void }): JSX.Element {
  const [armed, setArmed] = useState(false)
  return (
    <button type="button" className={`pb-btn small danger ${armed ? 'armed' : ''}`} disabled={disabled} onClick={() => (armed ? onConfirm() : setArmed(true))}>
      {armed ? 'Click again to delete' : 'Delete'}
    </button>
  )
}

const NONE: string[] = []

const nextOrder = (orders: number[]): number => Math.floor(Math.max(0, ...orders) / 10) * 10 + 10

/** Swaps the order of a record with its neighbour (two writes, like the original app). */
async function swap(kind: 'items' | 'phases' | 'projects' | 'groups', list: [string, { order: number }][], id: string, dir: -1 | 1): Promise<void> {
  const i = list.findIndex(([k]) => k === id)
  const j = i + dir
  if (i < 0 || j < 0 || j >= list.length) {
    notify('info', dir < 0 ? 'Already first.' : 'Already last.')
    return
  }
  const a = list[i][1].order
  const b = list[j][1].order
  const apply = useRoadmap.getState().apply
  if ((await apply('update', kind, id, { order: a === b ? b + dir : b })) !== false) await apply('update', kind, list[j][0], { order: a }, 'Moved.')
}

// ------------------------------------------------------------------ card

/** Linked board: any board in this workspace, or a new one made from a template (Bug triage, say). */
function BoardLink({ project, cardTitle, value, onChange }: { project: string; cardTitle: string; value: string; onChange(id: string): void }): JSX.Element {
  const boards = useWorkspace((s) => s.boards)
  const archived = useWorkspace((s) => s.meta?.archived) ?? NONE
  const [templates, setTemplates] = useState<TemplateInfo[] | null>(null)
  const [tpl, setTpl] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    void window.pb.pkg.listTemplates().then((l) => {
      setTemplates(l)
      setTpl((l.find((x) => /bug/i.test(x.title)) ?? l[0])?.path ?? '')
    })
  }, [])
  const list = Object.values(boards)
    .filter((b) => !archived.includes(b.id))
    .sort((a, b) => a.title.localeCompare(b.title))
  const make = async (): Promise<void> => {
    const chosen = templates?.find((x) => x.path === tpl)
    if (!chosen) return
    setBusy(true)
    try {
      const parent = await ensureProjectBoard(project)
      if (!parent) return
      const id = await cardBoardFromTemplate(chosen.path, parent, `${chosen.title}: ${cardTitle.trim() || 'card'}`)
      if (id) {
        onChange(id)
        notify('ok', `Made “${useWorkspace.getState().boards[id]?.title}”. Save the card to link it.`)
      }
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="rm-field">
      <span>Linked board</span>
      <div className="rm-folder-row">
        <select value={value} onChange={(e) => onChange(e.target.value)}>
          <option value="">None</option>
          {value && !boards[value] && <option value={value}>(missing board)</option>}
          {list.map((b) => (
            <option key={b.id} value={b.id}>
              {b.title}
            </option>
          ))}
        </select>
        {value && boards[value] && (
          <button type="button" className="pb-btn small" title="Open the board" onClick={() => useWorkspace.getState().navigate(value)}>
            <LayoutDashboard size={13} /> Open
          </button>
        )}
      </div>
      <div className="rm-folder-row">
        <select value={tpl} onChange={(e) => setTpl(e.target.value)} aria-label="Template for a new board">
          {(templates ?? []).map((x) => (
            <option key={x.path} value={x.path}>
              {x.title}
            </option>
          ))}
        </select>
        <button type="button" className="pb-btn small" disabled={busy || !tpl} onClick={() => void make()}>
          New board from template
        </button>
      </div>
      <small className="rm-meta">The card appears on the board's kanban and moves between its columns as its status changes, from here or from an agent.</small>
    </div>
  )
}

export function ItemEditor({
  doc,
  project,
  itemId,
  phaseId,
  onClose
}: {
  doc: RoadmapDoc
  project: string
  itemId: string | null
  phaseId: string
  onClose(): void
}): JSX.Element {
  const it = itemId ? doc.items[itemId] : null
  const { past, future } = phasesOf(doc, project)
  const inHistory = past.some(([id]) => id === phaseId)
  const [s, setS] = useState<Status>(it?.s ?? (inHistory ? 'done' : 'plan'))
  const [t, setT] = useState(it?.t ?? '')
  const [d, setD] = useState(it?.d ?? '')
  const [tag, setTag] = useState(it?.tag ?? '')
  const [phase, setPhase] = useState(it?.phase ?? phaseId)
  const [bag, setBag] = useState((it?.bag ?? []).join(', '))
  const [board, setBoard] = useState(it?.board ?? '')
  const apply = useRoadmap((x) => x.apply)
  const save = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    if (!t.trim()) { notify('info', 'Give the card a title.'); return }
    const data: Record<string, unknown> = { phase, s, t, d, tag, bag: bag.split(',').map((x) => x.trim()).filter(Boolean), board }
    const r = itemId ? await apply('update', 'items', itemId, data, 'Saved.') : await apply('set', 'items', null, data, 'Added.')
    if (r !== false) onClose()
  }
  const siblings = Object.entries(doc.items)
    .filter(([, x]) => x?.phase === it?.phase)
    .sort((a, b) => a[1].order - b[1].order)
  return (
    <Modal title={itemId ? 'Edit card' : 'New card'} onClose={onClose} wide>
      <form onSubmit={save} className="rm-form">
        <div className="rm-statuses" role="radiogroup" aria-label="Status">
          {STATUSES.map((k) => (
            <button type="button" key={k} role="radio" aria-checked={s === k} className={`rm-status-opt ${s === k ? 'on' : ''}`} onClick={() => setS(k)}>
              <span className={`rm-pip s-${k}`} />
              {STATUS_LABELS[k]}
            </button>
          ))}
        </div>
        <Field label="Title">
          <input autoFocus value={t} maxLength={120} onChange={(e) => setT(e.target.value)} />
        </Field>
        <Field label="Details">
          <textarea value={d} maxLength={500} rows={3} onChange={(e) => setD(e.target.value)} />
        </Field>
        <div className="rm-two">
          <Field label="Proof tag">
            <input value={tag} maxLength={60} placeholder="Tested live, Compiles" onChange={(e) => setTag(e.target.value)} />
          </Field>
          <Field label="Phase">
            <select value={phase} onChange={(e) => setPhase(e.target.value)}>
              {past.length > 0 && (
                <optgroup label="History">
                  {past.map(([id, p]) => (
                    <option key={id} value={id}>{(p.when ? p.when + ' · ' : '') + p.name}</option>
                  ))}
                </optgroup>
              )}
              {future.length > 0 && (
                <optgroup label="Plan">
                  {future.map(([id, p]) => (
                    <option key={id} value={id}>{(p.when ? p.when + ' · ' : '') + p.name}</option>
                  ))}
                </optgroup>
              )}
            </select>
          </Field>
        </div>
        <Field label="Chips (optional, comma-separated)">
          <input value={bag} maxLength={400} onChange={(e) => setBag(e.target.value)} />
        </Field>
        <BoardLink project={project} cardTitle={t} value={board} onChange={setBoard} />
        <div className="pb-modal-actions rm-actions">
          {itemId && (
            <>
              <button type="button" onClick={() => void swap('items', siblings, itemId, -1)}>Move up</button>
              <button type="button" onClick={() => void swap('items', siblings, itemId, 1)}>Move down</button>
              <DeleteButton onConfirm={() => void apply('delete', 'items', itemId, null, 'Deleted.').then((r) => r !== false && onClose())} />
            </>
          )}
          <span className="rm-spacer" />
          <button type="button" onClick={onClose}>Cancel</button>
          <button type="submit" className="primary">Save</button>
        </div>
      </form>
    </Modal>
  )
}

// ------------------------------------------------------------------ phase

export function PhaseEditor({ doc, project, phaseId, onClose }: { doc: RoadmapDoc; project: string; phaseId: string | null; onClose(): void }): JSX.Element {
  const ph = phaseId ? doc.phases[phaseId] : null
  const [when, setWhen] = useState(ph?.when ?? '')
  const [name, setName] = useState(ph?.name ?? '')
  const [note, setNote] = useState(ph?.note ?? '')
  const [future, setFuture] = useState(ph ? ph.future : true)
  const apply = useRoadmap((x) => x.apply)
  const cards = phaseId ? Object.values(doc.items).filter((i) => i?.phase === phaseId).length : 0
  const { past, future: fut } = phasesOf(doc, project)
  const save = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    if (!name.trim()) { notify('info', 'Give the phase a name.'); return }
    const data: Record<string, unknown> = { project, when, name, note, future }
    if (ph && ph.future !== future) data.order = nextOrder([...past, ...fut].map(([, p]) => p.order))
    const r = phaseId ? await apply('update', 'phases', phaseId, data, 'Saved.') : await apply('set', 'phases', null, data, 'Phase added.')
    if (r !== false) onClose()
  }
  return (
    <Modal title={phaseId ? 'Edit phase' : 'New phase'} onClose={onClose}>
      <form onSubmit={save} className="rm-form">
        <div className="rm-two">
          <Field label="When">
            <input value={when} maxLength={40} placeholder="Oct 14 – Oct 20, or Now" onChange={(e) => setWhen(e.target.value)} />
          </Field>
          <Field label="Name">
            <input autoFocus value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
          </Field>
        </div>
        <Field label="Note">
          <input value={note} maxLength={120} onChange={(e) => setNote(e.target.value)} />
        </Field>
        <div className="rm-field">
          <span>Side of the Today line</span>
          <div className="pb-seg">
            <button type="button" className={!future ? 'on' : ''} onClick={() => setFuture(false)}>History (done work)</button>
            <button type="button" className={future ? 'on' : ''} onClick={() => setFuture(true)}>Plan (work ahead)</button>
          </div>
        </div>
        {phaseId && <p className="rm-meta">{cards ? `${cards} card${cards === 1 ? '' : 's'} in this phase. Move or delete them before deleting the phase.` : 'This phase is empty.'}</p>}
        <div className="pb-modal-actions rm-actions">
          {phaseId && (
            <>
              <button type="button" onClick={() => void swap('phases', ph!.future ? fut : past, phaseId, -1)}>Move left</button>
              <button type="button" onClick={() => void swap('phases', ph!.future ? fut : past, phaseId, 1)}>Move right</button>
              <DeleteButton disabled={cards > 0} onConfirm={() => void apply('delete', 'phases', phaseId, null, 'Phase deleted.').then((r) => r !== false && onClose())} />
            </>
          )}
          <span className="rm-spacer" />
          <button type="button" onClick={onClose}>Cancel</button>
          <button type="submit" className="primary">Save</button>
        </div>
      </form>
    </Modal>
  )
}

// ------------------------------------------------------------------ project

export function ProjectEditor({
  doc,
  projectId,
  groupId,
  onClose,
  onCreated
}: {
  doc: RoadmapDoc
  projectId: string | null
  groupId?: string | null
  onClose(): void
  onCreated?(id: string): void
}): JSX.Element {
  const p = projectId ? doc.projects[projectId] : null
  const folders = groupsOf(doc)
  const [name, setName] = useState(p?.name ?? '')
  const [label, setLabel] = useState(p?.label ?? '')
  const [desc, setDesc] = useState(p?.desc ?? '')
  const [repo, setRepo] = useState(p?.repo ?? '')
  const [group, setGroup] = useState(p ? p.group ?? '' : groupId ?? folders[0]?.[0] ?? '')
  const apply = useRoadmap((x) => x.apply)
  const phases = projectId ? Object.values(doc.phases).filter((x) => x?.project === projectId).length : 0
  const siblings = projectsIn(doc, p?.group && doc.groups[p.group] ? p.group : null)
  const save = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    if (!name.trim()) { notify('info', 'Give the project a name.'); return }
    let r: string
    try {
      r = normalizeRepo(repo)
    } catch (err) {
      notify('info', (err as Error).message)
      return
    }
    const data: Record<string, unknown> = { name, label, desc, group, repo: r }
    if (projectId) {
      if ((await apply('update', 'projects', projectId, data, 'Saved.')) !== false) onClose()
    } else {
      const id = await apply('set', 'projects', null, data, 'Project added.')
      if (id) {
        onCreated?.(id)
        onClose()
      }
    }
  }
  const chooseFolder = async (): Promise<void> => {
    try {
      const f = await window.pb.roadmap.chooseFolder(projectId!)
      if (f) await savePlanBoardsNow(projectId!, false)
    } catch (e) {
      notify('warn', clean(e))
    }
  }
  return (
    <Modal title={projectId ? 'Edit project' : 'New project'} onClose={onClose} wide>
      <form onSubmit={save} className="rm-form">
        <div className="rm-two">
          <Field label="Name">
            <input autoFocus value={name} maxLength={60} placeholder="e.g. My Weapons Pack" onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field label="Short label">
            <input value={label} maxLength={8} placeholder="From the initials" onChange={(e) => setLabel(e.target.value)} />
          </Field>
        </div>
        <Field label="Description">
          <textarea value={desc} maxLength={600} rows={2} onChange={(e) => setDesc(e.target.value)} />
        </Field>
        <Field label="GitHub repo (optional)">
          <input value={repo} maxLength={200} placeholder="owner/name or a github.com link" onChange={(e) => setRepo(e.target.value)} />
        </Field>
        <Field label="Folder">
          <select value={group} onChange={(e) => setGroup(e.target.value)}>
            {folders.map(([id, g]) => (
              <option key={id} value={id}>{g.name}</option>
            ))}
            {!folders.length && <option value="">No folders yet</option>}
          </select>
        </Field>
        {projectId && (
          <div className="rm-field">
            <span>Plan-board folder on this PC</span>
            <div className="rm-folder-row">
              <code title={p?.folder ?? ''}>{p?.folder ?? 'None: plan boards stay in RoadWorks only'}</code>
              <button type="button" className="pb-btn small" onClick={() => void chooseFolder()}>
                <FolderOpen size={13} /> Choose…
              </button>
              {p?.folder && (
                <>
                  <button type="button" className="pb-btn small" onClick={() => void window.pb.roadmap.revealFolder(projectId).catch((e) => notify('warn', clean(e)))}>Show</button>
                  <button type="button" className="pb-btn small ghost" title="Stop copying plan boards" onClick={() => void window.pb.roadmap.clearFolder(projectId)}>
                    <X size={13} />
                  </button>
                </>
              )}
            </div>
            <small className="rm-meta">Every plan board of this project is also saved here, in a RoadWorks subfolder, as a .roadworks file.</small>
          </div>
        )}
        {projectId && <p className="rm-meta">{phases ? `${phases} phase${phases === 1 ? '' : 's'} in this project. Delete them before deleting the project.` : 'This project is empty.'}</p>}
        <div className="pb-modal-actions rm-actions">
          {projectId && (
            <>
              <button type="button" onClick={() => void swap('projects', siblings, projectId, -1)}>Move up</button>
              <button type="button" onClick={() => void swap('projects', siblings, projectId, 1)}>Move down</button>
              <DeleteButton disabled={phases > 0} onConfirm={() => void apply('delete', 'projects', projectId, null, 'Project deleted.').then((r) => r !== false && onClose())} />
            </>
          )}
          <span className="rm-spacer" />
          <button type="button" onClick={onClose}>Cancel</button>
          <button type="submit" className="primary">Save</button>
        </div>
      </form>
    </Modal>
  )
}

// ------------------------------------------------------------------ folder

export function FolderEditor({ doc, folderId, onClose }: { doc: RoadmapDoc; folderId: string | null; onClose(): void }): JSX.Element {
  const g = folderId ? doc.groups[folderId] : null
  const [name, setName] = useState(g?.name ?? '')
  const apply = useRoadmap((x) => x.apply)
  const count = folderId ? projectsIn(doc, folderId).length : 0
  const save = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    if (!name.trim()) { notify('info', 'Give the folder a name.'); return }
    const data = { name }
    const r = folderId ? await apply('update', 'groups', folderId, data, 'Saved.') : await apply('set', 'groups', null, data, 'Folder added.')
    if (r !== false) onClose()
  }
  return (
    <Modal title={folderId ? 'Edit folder' : 'New folder'} onClose={onClose}>
      <form onSubmit={save} className="rm-form">
        <Field label="Folder name">
          <input autoFocus value={name} maxLength={40} placeholder="A game or an area of work, e.g. Tools" onChange={(e) => setName(e.target.value)} />
        </Field>
        <p className="rm-meta">{folderId ? (count ? `${count} project${count === 1 ? '' : 's'} in this folder. Move or delete them before deleting the folder.` : 'This folder is empty.') : 'Folders appear as dropdowns at the top of the Roadmap.'}</p>
        <div className="pb-modal-actions rm-actions">
          {folderId && (
            <>
              <button type="button" onClick={() => void swap('groups', groupsOf(doc), folderId, -1)}>Move left</button>
              <button type="button" onClick={() => void swap('groups', groupsOf(doc), folderId, 1)}>Move right</button>
              <DeleteButton disabled={count > 0} onConfirm={() => void apply('delete', 'groups', folderId, null, 'Folder deleted.').then((r) => r !== false && onClose())} />
            </>
          )}
          <span className="rm-spacer" />
          <button type="button" onClick={onClose}>Cancel</button>
          <button type="submit" className="primary">Save</button>
        </div>
      </form>
    </Modal>
  )
}

// ------------------------------------------------------------------ roadmap name and logo

/** Shrinks a picked image to fit 128 x 128 (transparent) and returns a PNG data URL. */
function shrinkLogo(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!/^image\//.test(file.type)) return reject(new Error('Pick a PNG, JPG or WebP image.'))
    if (file.size > 10 * 1024 * 1024) return reject(new Error('That image is over 10 MB. Pick a smaller one.'))
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => {
      const size = 128
      const scale = Math.min(size / img.naturalWidth, size / img.naturalHeight)
      const w = Math.max(1, Math.round(img.naturalWidth * scale))
      const h = Math.max(1, Math.round(img.naturalHeight * scale))
      const c = document.createElement('canvas')
      c.width = size
      c.height = size
      const g = c.getContext('2d')!
      g.imageSmoothingQuality = 'high'
      g.drawImage(img, Math.round((size - w) / 2), Math.round((size - h) / 2), w, h)
      URL.revokeObjectURL(url)
      resolve(c.toDataURL('image/png'))
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error("That file couldn't be read as an image."))
    }
    img.src = url
  })
}

export function TitleEditor({ doc, onClose }: { doc: RoadmapDoc; onClose(): void }): JSX.Element {
  const [title, setTitle] = useState(doc.title)
  const [logo, setLogo] = useState(doc.logo ?? '')
  const apply = useRoadmap((x) => x.apply)
  const empty = !Object.keys(doc.projects).length && !Object.keys(doc.groups).length
  const save = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    if (!title.trim()) { notify('info', 'Give your roadmap a name.'); return }
    const data: Record<string, unknown> = { title }
    if (logo !== (doc.logo ?? '')) data.logo = logo
    if ((await apply('update', 'workspace', null, data, 'Saved.')) !== false) onClose()
  }
  const importFile = async (): Promise<void> => {
    if (!empty && !(await confirmDialog('Replace this roadmap?', { body: 'Importing replaces every folder, project and card in this workspace\'s roadmap with the file\'s.', okLabel: 'Replace', danger: true }))) return
    try {
      if (await window.pb.roadmap.importFile()) {
        notify('ok', 'Roadmap imported.')
        onClose()
      }
    } catch (e) {
      notify('warn', clean(e))
    }
  }
  return (
    <Modal title="Roadmap name & logo" onClose={onClose}>
      <form onSubmit={save} className="rm-form">
        <Field label="Roadmap name">
          <input autoFocus value={title} maxLength={60} placeholder="e.g. Night Owl Mods" onChange={(e) => setTitle(e.target.value)} />
        </Field>
        <div className="rm-field">
          <span>Logo</span>
          <div className="rm-logo-edit">
            <img className="rm-logo big" src={logo || DEFAULT_LOGO} alt="Logo preview" />
            <div className="rm-logo-actions">
              <div>
                <label className="pb-btn small">
                  Choose image…
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    hidden
                    onChange={(e) => {
                      const f = e.target.files?.[0]
                      e.target.value = ''
                      if (f) void shrinkLogo(f).then(setLogo, (err) => notify('warn', (err as Error).message))
                    }}
                  />
                </label>{' '}
                <button type="button" className="pb-btn small" onClick={() => setLogo('')}>Use default</button>
              </div>
              <small className="rm-meta">PNG, JPG or WebP. It's shrunk to fit and saved with this roadmap.</small>
            </div>
          </div>
        </div>
        <div className="rm-field">
          <span>Bring in a roadmap</span>
          <div>
            <button type="button" className="pb-btn small" onClick={() => void importFile()}>Import a roadmap file…</button>
          </div>
          <small className="rm-meta">A roadmap.json from the Development Roadmap app or another RoadWorks workspace.</small>
        </div>
        <div className="pb-modal-actions rm-actions">
          <span className="rm-spacer" />
          <button type="button" onClick={onClose}>Cancel</button>
          <button type="submit" className="primary">Save</button>
        </div>
      </form>
    </Modal>
  )
}
