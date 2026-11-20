import { useEffect, useRef, useState } from 'react'
import { create } from 'zustand'
import { ArrowLeft, ArrowRight, RotateCw, X, Link2, Camera, Globe } from 'lucide-react'
import { addNodeOfType, addNodesAt, makeNode } from '../../canvas/actions'
import { notify } from '../../store/notices'

export const useBrowserPanel = create<{ open: boolean; url: string; show(url?: string): void; hide(): void }>((set, get) => ({
  open: false,
  url: 'https://duckduckgo.com',
  show: (url) => set({ open: true, url: url ?? get().url }),
  hide: () => set({ open: false })
}))

interface PanelState {
  url: string
  title: string
  canBack: boolean
  canForward: boolean
  loading: boolean
}

/** A docked full browser (Electron WebContentsView) for logged-in sites and heavier lookups. */
export function BrowserPanel(): JSX.Element | null {
  const { open, url, hide } = useBrowserPanel()
  const host = useRef<HTMLDivElement>(null)
  const [st, setSt] = useState<PanelState>({ url, title: '', canBack: false, canForward: false, loading: false })
  const [addr, setAddr] = useState(url)
  const [width, setWidth] = useState(520)

  useEffect(() => window.pb.browser.onPanelState((s) => {
    setSt(s)
    setAddr(s.url)
  }), [])

  // Keep the native view glued to the placeholder; hide it while menus or dialogs are open.
  useEffect(() => {
    if (!open) {
      void window.pb.browser.closePanel()
      return
    }
    const el = host.current
    if (!el) return
    const bounds = (): { x: number; y: number; width: number; height: number } => {
      const r = el.getBoundingClientRect()
      return { x: r.left, y: r.top, width: r.width, height: r.height }
    }
    void window.pb.browser.openPanel(url, bounds())
    let hidden = false
    const sync = (): void => {
      const overlay = !!document.querySelector('.pb-modal, .pb-menu, .pb-palette, .pb-taskpop, .pb-quickadd, .pb-focus')
      if (overlay && !hidden) {
        hidden = true
        void window.pb.browser.setPanelBounds(null)
      } else if (!overlay) {
        hidden = false
        void window.pb.browser.setPanelBounds(bounds())
      }
    }
    const ro = new ResizeObserver(sync)
    ro.observe(el)
    const mo = new MutationObserver(sync)
    mo.observe(document.body, { childList: true, subtree: true })
    window.addEventListener('resize', sync)
    return () => {
      ro.disconnect()
      mo.disconnect()
      window.removeEventListener('resize', sync)
      void window.pb.browser.setPanelBounds(null)
    }
  }, [open, url])

  if (!open) return null
  return (
    <aside className="pane pb-bpanel" style={{ width }} data-pane="browser" aria-label="Side browser">
      <div
        className="pb-bpanel-resize"
        onPointerDown={(e) => {
          const sx = e.clientX
          const sw = width
          const move = (ev: PointerEvent): void => setWidth(Math.max(320, Math.min(window.innerWidth * 0.7, sw + sx - ev.clientX)))
          const up = (): void => {
            window.removeEventListener('pointermove', move)
            window.removeEventListener('pointerup', up)
          }
          window.addEventListener('pointermove', move)
          window.addEventListener('pointerup', up)
        }}
      />
      <div className="pane-head">
        <span className="title">Browser</span>
        {st.title && <span className="badge">{st.title}</span>}
        <span className="grow" />
        <button type="button" className="pb-icon-btn" onClick={hide} aria-label="Close browser" title="Close">
          <X size={15} />
        </button>
      </div>
      <form
        className="pb-bpanel-bar"
        onSubmit={(e) => {
          e.preventDefault()
          void window.pb.browser.panelNavigate('go', addr)
        }}
      >
        <button type="button" className="pb-icon-btn" disabled={!st.canBack} onClick={() => void window.pb.browser.panelNavigate('back')} aria-label="Back"><ArrowLeft size={15} /></button>
        <button type="button" className="pb-icon-btn" disabled={!st.canForward} onClick={() => void window.pb.browser.panelNavigate('forward')} aria-label="Forward"><ArrowRight size={15} /></button>
        <button type="button" className="pb-icon-btn" onClick={() => void window.pb.browser.panelNavigate('reload')} aria-label="Reload"><RotateCw size={14} className={st.loading ? 'spin' : ''} /></button>
        <input value={addr} onChange={(e) => setAddr(e.target.value)} onKeyDown={(e) => e.stopPropagation()} placeholder="Search or type an address" />
        <button type="button" className="pb-icon-btn" title="Add as link card" onClick={() => { if (st.url) addNodeOfType('link', undefined, { url: st.url }); notify('ok', 'Link added to the board.') }}><Link2 size={15} /></button>
        <button type="button" className="pb-icon-btn" title="Add as live page" onClick={() => st.url && addNodeOfType('browser', undefined, { url: st.url, title: st.title })}><Globe size={15} /></button>
        <button
          type="button"
          className="pb-icon-btn"
          title="Add a screenshot"
          onClick={async () => {
            try {
              const bytes = await window.pb.browser.capturePanel()
              const asset = await window.pb.asset.importBytes(bytes, `${st.title || 'page'} screenshot.png`)
              addNodesAt([makeNode('image', 0, 0, { asset, caption: st.url, rotation: 0, strokes: [], fit: true })])
            } catch (e) {
              notify('error', `Could not capture: ${(e as Error).message}`)
            }
          }}
        >
          <Camera size={15} />
        </button>
      </form>
      <div className="pb-bpanel-host" ref={host} />
    </aside>
  )
}
