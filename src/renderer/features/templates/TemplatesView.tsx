import { useEffect, useMemo, useState } from 'react'
import type { TemplateInfo } from '@shared/api'
import { PACKAGE_FILTER } from '@shared/packageFile'
import { FolderInput, LayoutTemplate, Plus, Search, Wand2 } from 'lucide-react'
import { useWorkspace } from '../../store/workspace'
import { notify } from '../../store/notices'
import { Modal } from '../../ui/dialogs'
import { importPackageFile } from './packages'
import { usePaneShown } from '../../ui/pages'
import './templates.css'

const clean = (e: unknown): string => String((e as Error)?.message ?? e).replace(/^Error invoking remote method '[^']+': (\w*Error: )?/, '')

/** One gallery entry: built in, or yours (this workspace). */
interface Entry {
  key: string
  title: string
  description: string
  category: string
  info: TemplateInfo
}

/** A template's picture, loaded when it scrolls in; a plain icon until then (or for an empty board). */
function Thumb({ load }: { load(): Promise<string | null> }): JSX.Element {
  const [src, setSrc] = useState<string | null | undefined>(undefined)
  useEffect(() => {
    let live = true
    load().then((s) => live && setSrc(s), () => live && setSrc(null))
    return () => {
      live = false
    }
  }, [])
  return (
    <div className="tpl-thumb">
      {src ? <img src={src} alt="" draggable={false} /> : <LayoutTemplate size={28} className={src === undefined ? 'tpl-loading' : ''} />}
    </div>
  )
}

const thumbOf = (e: Entry) => (): Promise<string | null> => window.pb.pkg.templateThumb(e.info.path)

async function use(e: Entry): Promise<void> {
  try {
    await importPackageFile(e.info.path, { asTemplate: true })
  } catch (err) {
    notify('error', `Could not use it: ${clean(err)}`)
  }
}

/** Making a template in three steps: which board, what it's called and for, and a look at it before it's saved. */
export function TemplateWizard({ onDone, onClose }: { onDone(): void; onClose(): void }): JSX.Element {
  const boards = useWorkspace((s) => s.boards)
  const meta = useWorkspace((s) => s.meta)
  const current = useWorkspace((s) => s.currentBoardId)
  const [step, setStep] = useState(0)
  const [boardId, setBoardId] = useState(current && current !== meta?.rootBoardId ? current : current ?? '')
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [category, setCategory] = useState('')
  const [preview, setPreview] = useState<string | null | undefined>(undefined)
  const [busy, setBusy] = useState(false)
  const [cats, setCats] = useState<string[]>([])
  useEffect(() => {
    void window.pb.pkg.listTemplates().then((l) => setCats([...new Set(l.map((t) => t.category).filter(Boolean))].sort()))
  }, [])
  const list = Object.values(boards)
    .filter((b) => !meta?.archived.includes(b.id))
    .sort((a, b) => a.title.localeCompare(b.title))
  const toStep = async (n: number): Promise<void> => {
    if (n === 1 && !title) setTitle(boards[boardId]?.title ?? '')
    if (n === 2) {
      setPreview(undefined)
      await useWorkspace.getState().flushSaves()
      window.pb.pkg.boardThumb(boardId, Object.values(useWorkspace.getState().boards)).then(setPreview, () => setPreview(null))
    }
    setStep(n)
  }
  const finish = async (): Promise<void> => {
    setBusy(true)
    try {
      await useWorkspace.getState().flushSaves()
      const all = Object.values(useWorkspace.getState().boards)
      await window.pb.pkg.saveTemplate(boardId, all, title.trim(), description.trim(), category.trim())
      notify('ok', `Saved “${title.trim()}” to your templates.`)
      onDone()
      onClose()
    } catch (e) {
      notify('error', clean(e))
    } finally {
      setBusy(false)
    }
  }
  const steps = ['Pick a board', 'Describe it', 'Check and save']
  return (
    <Modal title="Create a template" onClose={onClose} wide>
      <div className="rm-form tpl-wizard">
        <ol className="tpl-steps">
          {steps.map((s, i) => (
            <li key={s} className={i === step ? 'on' : i < step ? 'done' : ''}>
              {s}
            </li>
          ))}
        </ol>
        {step === 0 && (
          <>
            <p className="rm-meta">The board and the boards inside it become the template, with their notes, lists and pictures.</p>
            <label className="rm-field">
              <span>Board</span>
              <select value={boardId} onChange={(e) => setBoardId(e.target.value)}>
                {list.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.title}
                    {b.id === current ? ' (open now)' : ''}
                  </option>
                ))}
              </select>
            </label>
          </>
        )}
        {step === 1 && (
          <>
            <label className="rm-field">
              <span>Name</span>
              <input autoFocus maxLength={80} value={title} onChange={(e) => setTitle(e.target.value)} />
            </label>
            <label className="rm-field">
              <span>What is it for?</span>
              <textarea rows={3} maxLength={300} placeholder="Shown under the picture in the gallery" value={description} onChange={(e) => setDescription(e.target.value)} />
            </label>
            <label className="rm-field">
              <span>Category (optional)</span>
              <input list="tpl-cats" maxLength={40} placeholder="Planning, Bugs, Missions…" value={category} onChange={(e) => setCategory(e.target.value)} />
              <datalist id="tpl-cats">
                {cats.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </label>
          </>
        )}
        {step === 2 && (
          <div className="tpl-check">
            <div className="tpl-thumb big">{preview ? <img src={preview} alt="Preview" /> : preview === null ? <span className="rm-meta">This board is empty.</span> : <LayoutTemplate size={32} className="tpl-loading" />}</div>
            <div className="tpl-check-side">
              <b>{title.trim() || 'Untitled'}</b>
              <span className="rm-meta">{description.trim() || 'No description.'}</span>
              {category.trim() && <span className="tpl-cat">{category.trim()}</span>}
            </div>
          </div>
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
          {step < 2 ? (
            <button type="button" className="primary" disabled={step === 0 ? !boardId : !title.trim()} onClick={() => void toStep(step + 1)}>
              Next
            </button>
          ) : (
            <button type="button" className="primary" disabled={busy} onClick={() => void finish()}>
              Save template
            </button>
          )}
        </div>
      </div>
    </Modal>
  )
}

function Preview({ e, onClose }: { e: Entry; onClose(): void }): JSX.Element {
  return (
    <Modal title={e.title} onClose={onClose} wide>
      <div className="tpl-check">
        <Thumb load={thumbOf(e)} />
        <div className="tpl-check-side">
          <span>{e.description || 'No description.'}</span>
          {e.category && <span className="tpl-cat">{e.category}</span>}
          <div className="tpl-actions">
            <button className="pb-btn primary" onClick={() => void use(e).then(onClose)}>
              <Plus size={14} /> New board from this
            </button>
          </div>
        </div>
      </div>
    </Modal>
  )
}

export function TemplatesView(): JSX.Element {
  const [local, setLocal] = useState<TemplateInfo[] | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [q, setQ] = useState('')
  const [cat, setCat] = useState('')
  const [wizard, setWizard] = useState(false)
  const [preview, setPreview] = useState<Entry | null>(null)
  const parentTitle = useWorkspace((s) => s.boards[s.currentBoardId ?? '']?.title)
  const reload = (): void => {
    window.pb.pkg.listTemplates().then(setLocal, (e) => setErr(clean(e)))
  }
  useEffect(reload, [])

  const entries = useMemo<Entry[]>(() => (local ?? []).map((t): Entry => ({ key: t.path, title: t.title, description: t.description, category: t.category, info: t })), [local])
  const cats = useMemo(() => [...new Set(entries.map((e) => e.category).filter(Boolean))].sort(), [entries])
  const words = q.toLowerCase().split(/\s+/).filter(Boolean)
  const shown = entries.filter((e) => (!cat || e.category === cat) && words.every((w) => `${e.title} ${e.description} ${e.category}`.toLowerCase().includes(w)))
  const showSources = usePaneShown('templates', 'sources')
  const showGallery = usePaneShown('templates', 'templates')
  const builtIn = shown.filter((e) => e.info.builtin)
  const yours = shown.filter((e) => !e.info.builtin)
  const jump = (id: string): void => document.getElementById(id)?.scrollIntoView({ block: 'start', behavior: 'smooth' })
  const section = (id: string, title: string, list: Entry[], empty: string): JSX.Element => (
    <>
      <div className="section-head" id={id}>
        {title}
        <span className="n">{list.length}</span>
      </div>
      <div className="tpl-grid">
        {list.length ? (
          list.map((e) => (
            <div key={e.key} className="tpl-card">
              <button className="tpl-open" onClick={() => setPreview(e)} title="Preview">
                <Thumb load={thumbOf(e)} />
                <span className="tpl-name">{e.title}</span>
                <span className="tpl-desc">{e.description}</span>
                <span className="tpl-meta">{e.category && <span className="tpl-cat">{e.category}</span>}</span>
              </button>
              <button className="tpl-use" onClick={() => void use(e)}>
                <Plus size={13} /> Use
              </button>
            </div>
          ))
        ) : (
          <div className="pb-empty-small">{empty}</div>
        )}
      </div>
    </>
  )
  return (
    <>
      {showSources && (
        <section className="pane side" data-pane="sources" aria-label="Sources">
          <div className="pane-head">
            <span className="title">Sources</span>
          </div>
          <div className="pane-body pad">
            <div className="stack">
              <button className="btn primary block" onClick={() => setWizard(true)}>
                <Wand2 size={14} /> Create a template
              </button>
              <button
                className="btn outline block"
                onClick={async () => {
                  const [p] = await window.pb.app.pickFiles([PACKAGE_FILTER], false)
                  if (p) await importPackageFile(p, { asTemplate: false })
                }}
              >
                <FolderInput size={14} /> Import a board package
              </button>
            </div>
            <div className="section-head">Show</div>
            <div className="rows">
              <button type="button" className="rowbtn" onClick={() => jump('tpl-builtin')}>
                <LayoutTemplate size={14} />
                <span className="grow">Built in</span>
                <span className="n">{builtIn.length}</span>
              </button>
              <button type="button" className="rowbtn" onClick={() => jump('tpl-yours')}>
                <LayoutTemplate size={14} />
                <span className="grow">Yours</span>
                <span className="n">{yours.length}</span>
              </button>
            </div>
            {cats.length > 0 && (
              <>
                <div className="section-head">Category</div>
                <div className="rows tpl-chips" role="group" aria-label="Category">
                  <button className={`rowbtn ${!cat ? 'lit on' : ''}`} onClick={() => setCat('')}>
                    <span className="grow">All</span>
                  </button>
                  {cats.map((c) => (
                    <button key={c} className={`rowbtn ${cat === c ? 'lit on' : ''}`} onClick={() => setCat(cat === c ? '' : c)}>
                      <span className="grow">{c}</span>
                      <span className="n">{entries.filter((e) => e.category === c).length}</span>
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
        </section>
      )}
      {showGallery && (
        <section className="pane grow pb-templates" data-pane="templates" aria-label="Templates">
          <div className="pane-head">
            <span className="title">Templates</span>
            <span className="badge">{shown.length}</span>
            <span className="dim">New boards go inside “{parentTitle ?? 'the current board'}”</span>
            <span className="grow" />
            <label className="searchbox narrow">
              <Search size={13} className="glyph" />
              <input className="field" placeholder="Search templates" aria-label="Search templates" value={q} onChange={(e) => setQ(e.target.value)} />
            </label>
          </div>
          <div className="pane-body pad">
            {err && <div className="pb-welcome-err">{err}</div>}
            {section('tpl-builtin', 'Built in', builtIn, 'No built-in template matches.')}
            {section('tpl-yours', 'Yours', yours, 'Create a template from any board to reuse its layout.')}
          </div>
        </section>
      )}
      {wizard && <TemplateWizard onDone={reload} onClose={() => setWizard(false)} />}
      {preview && <Preview e={preview} onClose={() => setPreview(null)} />}
    </>
  )
}
