import * as pdfjs from 'pdfjs-dist'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl

const docs = new Map<string, Promise<PDFDocumentProxy>>()
const users = new Map<string, number>()

/**
 * Loads (and caches) a PDF document by URL. Call releasePdf when done. Unused documents beyond
 * the 6 most recent are closed; documents still shown somewhere are never closed.
 */
export function loadPdf(url: string): Promise<PDFDocumentProxy> {
  users.set(url, (users.get(url) ?? 0) + 1)
  const hit = docs.get(url)
  if (hit) {
    docs.delete(url)
    docs.set(url, hit)
    return hit
  }
  const p = pdfjs.getDocument({ url }).promise
  docs.set(url, p)
  p.catch(() => docs.delete(url))
  trim()
  return p
}

export function releasePdf(url: string): void {
  const n = (users.get(url) ?? 1) - 1
  if (n <= 0) users.delete(url)
  else users.set(url, n)
  trim()
}

function trim(): void {
  for (const [u, d] of docs) {
    if (docs.size <= 6) break
    if (users.get(u)) continue
    docs.delete(u)
    void d.then((x) => x.loadingTask.destroy()).catch(() => {})
  }
}

/** Renders one page to a canvas so it fits `width` CSS pixels. Returns the canvas. */
export async function renderPage(doc: PDFDocumentProxy, pageNo: number, width: number, canvas?: HTMLCanvasElement, dpr = window.devicePixelRatio || 1): Promise<HTMLCanvasElement> {
  const page = await doc.getPage(Math.min(Math.max(1, pageNo), doc.numPages))
  const base = page.getViewport({ scale: 1 })
  const scale = (width / base.width) * dpr
  const vp = page.getViewport({ scale })
  const c = canvas ?? document.createElement('canvas')
  c.width = Math.floor(vp.width)
  c.height = Math.floor(vp.height)
  c.style.width = `${Math.floor(vp.width / dpr)}px`
  c.style.height = `${Math.floor(vp.height / dpr)}px`
  const ctx = c.getContext('2d')!
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, c.width, c.height)
  await page.render({ canvas: c, canvasContext: ctx, viewport: vp }).promise
  return c
}

export async function pageText(doc: PDFDocumentProxy, pageNo: number): Promise<string> {
  const page = await doc.getPage(pageNo)
  const tc = await page.getTextContent()
  return tc.items.map((i) => ('str' in i ? i.str : '')).join(' ')
}
