import { useEffect, useRef, useState, type ReactNode } from 'react'
import { create } from 'zustand'

interface PromptReq {
  kind: 'prompt'
  title: string
  label?: string
  value: string
  placeholder?: string
  okLabel: string
  multiline?: boolean
  resolve(v: string | null): void
}
interface ConfirmReq {
  kind: 'confirm'
  title: string
  body?: ReactNode
  okLabel: string
  danger?: boolean
  resolve(v: boolean): void
}
type Req = PromptReq | ConfirmReq

const useDialogs = create<{ req: Req | null; set(r: Req | null): void }>((set) => ({ req: null, set: (req) => set({ req }) }))

export function promptText(title: string, opts: { value?: string; label?: string; placeholder?: string; okLabel?: string; multiline?: boolean } = {}): Promise<string | null> {
  return new Promise((resolve) =>
    useDialogs.getState().set({
      kind: 'prompt',
      title,
      label: opts.label,
      value: opts.value ?? '',
      placeholder: opts.placeholder,
      okLabel: opts.okLabel ?? 'Save',
      multiline: opts.multiline,
      resolve
    })
  )
}

export function confirmDialog(title: string, opts: { body?: ReactNode; okLabel?: string; danger?: boolean } = {}): Promise<boolean> {
  return new Promise((resolve) =>
    useDialogs.getState().set({ kind: 'confirm', title, body: opts.body, okLabel: opts.okLabel ?? 'OK', danger: opts.danger, resolve })
  )
}

export function Modal({ title, children, onClose, wide, className }: { title: string; children: ReactNode; onClose(): void; wide?: boolean; className?: string }): JSX.Element {
  useEffect(() => {
    const k = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        onClose()
      }
    }
    window.addEventListener('keydown', k, true)
    return () => window.removeEventListener('keydown', k, true)
  }, [onClose])
  return (
    <div className="pb-modal-backdrop" onMouseDown={onClose}>
      <div className={`pb-modal ${wide ? 'wide' : ''} ${className ?? ''}`} role="dialog" aria-label={title} onMouseDown={(e) => e.stopPropagation()}>
        <h2>{title}</h2>
        {children}
      </div>
    </div>
  )
}

function PromptBody({ r, done }: { r: PromptReq; done(): void }): JSX.Element {
  const [v, setV] = useState(r.value)
  const ref = useRef<HTMLInputElement & HTMLTextAreaElement>(null)
  useEffect(() => {
    ref.current?.focus()
    ref.current?.select()
  }, [])
  const ok = (): void => {
    r.resolve(v)
    done()
  }
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        ok()
      }}
    >
      {r.label && <label className="pb-field-label">{r.label}</label>}
      {r.multiline ? (
        <textarea ref={ref} value={v} placeholder={r.placeholder} rows={5} onChange={(e) => setV(e.target.value)} />
      ) : (
        <input ref={ref} value={v} placeholder={r.placeholder} onChange={(e) => setV(e.target.value)} />
      )}
      <div className="pb-modal-actions">
        <button type="button" onClick={() => { r.resolve(null); done() }}>
          Cancel
        </button>
        <button type="submit" className="primary">
          {r.okLabel}
        </button>
      </div>
    </form>
  )
}

export function DialogHost(): JSX.Element | null {
  const { req, set } = useDialogs()
  if (!req) return null
  const done = (): void => set(null)
  if (req.kind === 'prompt')
    return (
      <Modal title={req.title} onClose={() => { req.resolve(null); done() }}>
        <PromptBody r={req} done={done} />
      </Modal>
    )
  return (
    <Modal title={req.title} onClose={() => { req.resolve(false); done() }}>
      {req.body && <div className="pb-modal-body">{req.body}</div>}
      <div className="pb-modal-actions">
        <button onClick={() => { req.resolve(false); done() }}>Cancel</button>
        <button autoFocus className={req.danger ? 'danger' : 'primary'} onClick={() => { req.resolve(true); done() }}>
          {req.okLabel}
        </button>
      </div>
    </Modal>
  )
}
