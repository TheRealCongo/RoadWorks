import { useEffect, useRef, useState } from 'react'
import { FileText, ChevronLeft, ChevronRight, ZoomIn, ZoomOut, Search, Pin, ExternalLink, BookmarkCheck } from 'lucide-react'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import type { AssetInfo } from '@shared/api'
import { registerNode } from '../registry'
import type { NodeViewProps } from '../types'
import { assetUrl, canvasToAsset, MissingAsset } from '../media/assets'
import { loadPdf, pageText, releasePdf, renderPage } from './pdfDocs'
import { useWorkspace } from '../../store/workspace'
import { makeNode } from '../../canvas/actions'
import { notify } from '../../store/notices'
import '../media/style.css'
import './style.css'

interface PdfData {
  asset: AssetInfo | null
  page: number
  pageCount?: number
}

function usePdf(asset: AssetInfo | null): { doc: PDFDocumentProxy | null; error: string | null } {
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    if (!asset) return
    let alive = true
    const url = assetUrl(asset)
    loadPdf(url)
      .then((d) => alive && setDoc(d))
      .catch((e) => alive && setError(String(e?.message ?? e)))
    return () => {
      alive = false
      releasePdf(url)
    }
  }, [asset])
  return { doc, error }
}

function PageCanvas({ doc, page, width }: { doc: PDFDocumentProxy; page: number; width: number }): JSX.Element {
  const host = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let alive = true
    const c = document.createElement('canvas')
    void renderPage(doc, page, width, c).then(() => {
      if (!alive || !host.current) return
      host.current.replaceChildren(c)
    })
    return () => {
      alive = false
    }
  }, [doc, page, width])
  return <div ref={host} className="pb-pdf-canvas" style={{ width }} />
}

function PdfView({ node, update, updateQuiet, selected }: NodeViewProps<PdfData>): JSX.Element {
  const d = node.data
  const { doc, error } = usePdf(d.asset)
  useEffect(() => {
    if (!doc || d.pageCount === doc.numPages) return
    const first = d.pageCount === undefined
    void doc.getPage(1).then((pg) => {
      const vp = pg.getViewport({ scale: 1 })
      updateQuiet((n) => {
        ;(n.data as PdfData).pageCount = doc.numPages
        // First load: match the node to the page shape (plus the footer).
        if (first) n.h = Math.round((n.w * vp.height) / vp.width) + 28
      })
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc])
  if (!d.asset || error) return <MissingAsset name={d.asset?.name ?? 'PDF'} />
  const width = Math.max(80, Math.round(node.w - 2))
  return (
    <div className="pb-pdf">
      <div className="pb-pdf-page">{doc ? <PageCanvas doc={doc} page={d.page} width={width} /> : <div className="pb-empty-small">Loading…</div>}</div>
      <div className="pb-pdf-foot">
        <span className="name" title={d.asset.name}>{d.asset.name}</span>
        {selected && doc && (
          <span className="nav nodrag">
            <button className="pb-icon-btn" disabled={d.page <= 1} onClick={() => update((x) => { x.page = Math.max(1, x.page - 1) })} aria-label="Previous page"><ChevronLeft size={14} /></button>
            <span>{d.page} / {doc.numPages}</span>
            <button className="pb-icon-btn" disabled={d.page >= doc.numPages} onClick={() => update((x) => { x.page = Math.min(doc.numPages, x.page + 1) })} aria-label="Next page"><ChevronRight size={14} /></button>
          </span>
        )}
        {!selected && d.pageCount && <span className="count">{d.pageCount} pages</span>}
      </div>
    </div>
  )
}

function Thumb({ doc, page, on, onClick }: { doc: PDFDocumentProxy; page: number; on: boolean; onClick(): void }): JSX.Element {
  const ref = useRef<HTMLButtonElement>(null)
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const io = new IntersectionObserver((es) => es.some((e) => e.isIntersecting) && setVisible(true))
    io.observe(el)
    return () => io.disconnect()
  }, [])
  return (
    <button ref={ref} className={`pb-pdf-thumb ${on ? 'on' : ''}`} onClick={onClick}>
      {visible ? <PageCanvas doc={doc} page={page} width={120} /> : <div style={{ width: 120, height: 160 }} />}
      <span>{page}</span>
    </button>
  )
}

function PdfEditor({ node, boardId, update }: NodeViewProps<PdfData>): JSX.Element {
  const d = node.data
  const { doc } = usePdf(d.asset)
  const [page, setPage] = useState(d.page)
  const [zoom, setZoom] = useState(1)
  const [q, setQ] = useState('')
  const [hits, setHits] = useState<{ page: number; snippet: string }[] | null>(null)
  const mainRef = useRef<HTMLDivElement>(null)
  const [mainW, setMainW] = useState(800)
  useEffect(() => {
    const el = mainRef.current
    if (!el) return
    const ro = new ResizeObserver(() => setMainW(el.clientWidth - 48))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  if (!doc) return <div className="pb-empty">Loading PDF…</div>
  const search = async (): Promise<void> => {
    const needle = q.trim().toLowerCase()
    if (!needle) return setHits(null)
    const out: { page: number; snippet: string }[] = []
    for (let p = 1; p <= doc.numPages; p++) {
      const text = await pageText(doc, p)
      const i = text.toLowerCase().indexOf(needle)
      if (i >= 0) out.push({ page: p, snippet: '…' + text.slice(Math.max(0, i - 40), i + 80) + '…' })
    }
    setHits(out)
  }
  const pin = async (): Promise<void> => {
    try {
      const c = await renderPage(doc, page, 1400, undefined, 1)
      const asset = await canvasToAsset(c, `${d.asset?.name.replace(/\.pdf$/i, '') ?? 'page'} p${page}.png`)
      const s = useWorkspace.getState()
      const img = makeNode('image', node.x + node.w + 40, node.y, { asset, caption: `${d.asset?.name ?? 'PDF'}, page ${page}`, rotation: 0, strokes: [], fit: true })
      s.change(boardId, (b) => {
        img.z = Math.max(0, ...b.nodes.map((n) => n.z)) + 1
        if (node.parentId) img.parentId = node.parentId
        b.nodes.push(img)
      })
      notify('ok', `Page ${page} pinned next to the PDF.`)
    } catch (e) {
      notify('error', `Could not pin the page: ${(e as Error).message}`)
    }
  }
  return (
    <div className="pb-pdfed" onKeyDown={(e) => {
      e.stopPropagation()
      if (e.target instanceof HTMLInputElement) return
      if (e.key === 'ArrowRight' || e.key === 'PageDown') setPage((p) => Math.min(doc.numPages, p + 1))
      if (e.key === 'ArrowLeft' || e.key === 'PageUp') setPage((p) => Math.max(1, p - 1))
    }} tabIndex={0}>
      <aside className="pb-pdfed-thumbs">
        {Array.from({ length: doc.numPages }, (_, i) => (
          <Thumb key={i} doc={doc} page={i + 1} on={page === i + 1} onClick={() => setPage(i + 1)} />
        ))}
      </aside>
      <div className="pb-pdfed-main">
        <div className="pb-pdfed-bar">
          <button className="pb-icon-btn" disabled={page <= 1} onClick={() => setPage(page - 1)} aria-label="Previous page"><ChevronLeft size={16} /></button>
          <span className="pg">{page} / {doc.numPages}</span>
          <button className="pb-icon-btn" disabled={page >= doc.numPages} onClick={() => setPage(page + 1)} aria-label="Next page"><ChevronRight size={16} /></button>
          <span className="sep" />
          <button className="pb-icon-btn" onClick={() => setZoom((z) => Math.max(0.4, z / 1.25))} aria-label="Zoom out"><ZoomOut size={16} /></button>
          <span className="pg">{Math.round(zoom * 100)}%</span>
          <button className="pb-icon-btn" onClick={() => setZoom((z) => Math.min(4, z * 1.25))} aria-label="Zoom in"><ZoomIn size={16} /></button>
          <span className="sep" />
          <div className="pb-filter">
            <Search size={14} />
            <input placeholder="Search the PDF" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void search()} />
          </div>
          <span className="grow" />
          <button className="pb-btn small" onClick={() => update((x) => { x.page = page })} title="Show this page on the board"><BookmarkCheck size={13} /> Use as cover</button>
          <button className="pb-btn small" onClick={() => void pin()}><Pin size={13} /> Pin page to board</button>
          <button className="pb-btn small" onClick={() => d.asset && void window.pb.asset.openWith(d.asset.id)}><ExternalLink size={13} /> Open in PDF reader</button>
        </div>
        {hits && (
          <div className="pb-pdfed-hits">
            {hits.length === 0 ? <span>No matches for “{q}”.</span> : hits.map((h) => (
              <button key={h.page} onClick={() => setPage(h.page)}><b>Page {h.page}</b> {h.snippet}</button>
            ))}
          </div>
        )}
        <div className="pb-pdfed-page" ref={mainRef}>
          <PageCanvas doc={doc} page={page} width={Math.round(Math.min(mainW, 1000) * zoom)} />
        </div>
      </div>
    </div>
  )
}

registerNode<PdfData>({
  type: 'pdf',
  label: 'PDF',
  icon: FileText,
  category: 'media',
  description: 'A PDF with page thumbnails, search and “pin page to board”.',
  defaultSize: { w: 300, h: 420 },
  minSize: { w: 140, h: 180 },
  dataVersion: 1,
  editable: false,
  heavy: true,
  hidden: true,
  createData: () => ({ asset: null, page: 1 }),
  Component: PdfView,
  FocusEditor: PdfEditor,
  toText: (d) => d.asset?.name ?? 'PDF',
  assetRefs: (d) => (d.asset ? [d.asset.id] : []),
  dropPriority: 20,
  fromDrop: (f) => (f.asset && (f.asset.mime === 'application/pdf' || f.asset.ext === 'pdf') ? { asset: f.asset, page: 1 } : null)
})
