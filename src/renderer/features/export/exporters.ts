import { PDFDocument, PDFString, StandardFonts, rgb } from 'pdf-lib'
import { linkAnnotations, nodeLinkUrl } from './pdfLinks'
import type { Board, NodeRecord } from '@shared/model'
import { tiptapToMarkdown } from '@shared/markdown'
import { commentsMarkdown, threadPoint } from '@shared/threads'
import { useWorkspace } from '../../store/workspace'
import { useSettings } from '../../store/settings'
import { notify } from '../../store/notices'
import { boardBounds, captureRegion, frameRect } from './capture'
import { absolutePos, nodeMap } from '../../store/boardOps'
import { getNodeDef } from '../../nodes/registry'

const safeName = (s: string): string => s.replace(/[<>:"/\\|?*\u0000-\u001f]+/g, '').trim().slice(0, 80) || 'board'

function current(): Board {
  const s = useWorkspace.getState()
  if (!s.currentBoardId) throw new Error('Open a board first')
  return s.boards[s.currentBoardId]
}

function fail(e: unknown): void {
  notify('error', `Export failed: ${String((e as Error)?.message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')}`)
}

export async function exportPng(target: 'board' | 'selection' | 'frame', frameId?: string): Promise<void> {
  try {
    const b = current()
    const s = useWorkspace.getState()
    const region =
      target === 'frame' && frameId ? frameRect(b, frameId) : target === 'selection' ? boardBounds(b, s.selection) : boardBounds(b)
    if (!region) return void notify('warn', target === 'selection' ? 'Select something to export first.' : 'This board is empty.')
    const name = target === 'frame' && frameId ? ((b.nodes.find((n) => n.id === frameId)?.data as { title?: string })?.title ?? 'frame') : b.title
    const path = await window.pb.app.saveDialog(safeName(name) + '.png', [{ name: 'PNG image', extensions: ['png'] }])
    if (!path) return
    notify('info', 'Rendering image…')
    const img = await captureRegion(region, useSettings.getState().settings.exportScale, target === 'frame' ? 0 : 32)
    await window.pb.file.writeBytes(path, img.bytes)
    notify('ok', `Saved ${img.width} × ${img.height} image.`, { label: 'Show file', run: () => void window.pb.app.showItemInFolder(path) })
  } catch (e) {
    fail(e)
  }
}

export function orderedFrames(b: Board): NodeRecord[] {
  const frames = b.nodes.filter((n) => n.type === 'frame')
  const order = b.frameOrder ?? []
  const map = nodeMap(b)
  return frames.sort((a, c) => {
    const ia = order.indexOf(a.id)
    const ic = order.indexOf(c.id)
    if (ia !== -1 && ic !== -1) return ia - ic
    if (ia !== -1) return -1
    if (ic !== -1) return 1
    const pa = absolutePos(b, a.id, map)
    const pc = absolutePos(b, c.id, map)
    return Math.abs(pa.y - pc.y) > 80 ? pa.y - pc.y : pa.x - pc.x
  })
}

export interface PdfOptions {
  page: 'fit' | 'a4' | 'letter'
  landscape: boolean
  titlePage: boolean
  wholeBoard: boolean
  /** Adds pages listing the open comments, grouped by frame. */
  comments?: boolean
}

/** pdf-lib's standard fonts only encode WinAnsi; anything else becomes '?'. */
export function pdfSafe(s: string): string {
  return s.replace(/[^\x20-\x7E\xA0-\xFF\u2013\u2014\u2018\u2019\u201C\u201D\u2022\u2026\u20AC]/g, '?')
}

/** Splits text into lines no wider than maxWidth at the given size. */
export function wrapText(text: string, maxWidth: number, width: (s: string) => number): string[] {
  const lines: string[] = []
  for (const para of text.split('\n')) {
    let line = ''
    for (const word of para.split(/\s+/).filter(Boolean)) {
      const next = line ? line + ' ' + word : word
      if (width(next) <= maxWidth) {
        line = next
        continue
      }
      if (line) lines.push(line)
      // A single word wider than the line: hard-break it.
      let w = word
      while (width(w) > maxWidth && w.length > 1) {
        let cut = w.length - 1
        while (cut > 1 && width(w.slice(0, cut)) > maxWidth) cut--
        lines.push(w.slice(0, cut))
        w = w.slice(cut)
      }
      line = w
    }
    lines.push(line)
  }
  return lines
}

const SIZES = { a4: [595.28, 841.89], letter: [612, 792] }

export async function exportPdf(opts: PdfOptions): Promise<void> {
  try {
    const b = current()
    const frames = opts.wholeBoard ? [] : orderedFrames(b)
    const regions = opts.wholeBoard || frames.length === 0 ? [{ title: b.title, rect: boardBounds(b) }] : frames.map((f) => ({ title: (f.data as { title?: string }).title ?? 'Frame', rect: frameRect(b, f.id) }))
    if (!regions[0].rect) return void notify('warn', 'This board is empty.')
    const path = await window.pb.app.saveDialog(safeName(b.title) + '.pdf', [{ name: 'PDF document', extensions: ['pdf'] }])
    if (!path) return
    notify('info', `Rendering ${regions.length} page${regions.length === 1 ? '' : 's'}…`)
    const pdf = await PDFDocument.create()
    pdf.setTitle(b.title)
    pdf.setCreator('RoadWorks')
    const font = await pdf.embedFont(StandardFonts.Helvetica)
    const bold = await pdf.embedFont(StandardFonts.HelveticaBold)
    const pageSize = (aspectW: number, aspectH: number): [number, number] => {
      if (opts.page === 'fit') {
        const longSide = 842
        return aspectW >= aspectH ? [longSide, (longSide * aspectH) / aspectW] : [(longSide * aspectW) / aspectH, longSide]
      }
      const [w, h] = SIZES[opts.page]
      return opts.landscape ? [h, w] : [w, h]
    }
    if (opts.titlePage) {
      const [w, h] = opts.page === 'fit' ? [842, 595] : pageSize(1, 1)
      const p = pdf.addPage([w, h])
      p.drawText(pdfSafe(b.title), { x: 56, y: h / 2 + 10, size: 30, font: bold, color: rgb(0.1, 0.12, 0.14) })
      p.drawText(new Date().toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' }), { x: 56, y: h / 2 - 24, size: 13, font, color: rgb(0.35, 0.38, 0.42) })
      p.drawText(`${regions.length} page${regions.length === 1 ? '' : 's'}`, { x: 56, y: h / 2 - 44, size: 11, font, color: rgb(0.45, 0.48, 0.52) })
    }
    for (const reg of regions) {
      if (!reg.rect) continue
      const img = await captureRegion(reg.rect, 2, frames.length ? 0 : 32)
      const png = await pdf.embedPng(img.bytes)
      const [pw, ph] = pageSize(img.width, img.height)
      const page = pdf.addPage([pw, ph])
      const margin = opts.page === 'fit' ? 0 : 28
      const header = opts.page === 'fit' ? 0 : 22
      const availW = pw - margin * 2
      const availH = ph - margin * 2 - header
      const k = Math.min(availW / img.width, availH / img.height)
      const w = img.width * k
      const h = img.height * k
      if (header) page.drawText(pdfSafe(reg.title), { x: margin, y: ph - margin - 12, size: 11, font: bold, color: rgb(0.2, 0.22, 0.25) })
      const placed = { x: margin + (availW - w) / 2, y: margin + (availH - h) / 2, w, h }
      page.drawImage(png, { x: placed.x, y: placed.y, width: w, height: h })
      // Link, video and browser cards stay clickable in the PDF.
      const pad = frames.length ? 0 : 32
      const captured = { x: reg.rect.x - pad, y: reg.rect.y - pad, w: reg.rect.w + pad * 2, h: reg.rect.h + pad * 2 }
      const map = nodeMap(b)
      const links = b.nodes
        .map((n) => ({ n, url: nodeLinkUrl(n.type, n.data) }))
        .filter((x): x is { n: NodeRecord; url: string } => !!x.url)
        .map(({ n, url }) => ({ url, rect: { ...absolutePos(b, n.id, map), w: n.w, h: n.h } }))
      for (const a of linkAnnotations(captured, placed, links)) {
        const annot = pdf.context.obj({
          Type: 'Annot',
          Subtype: 'Link',
          Rect: a.rect,
          Border: [0, 0, 0],
          A: { Type: 'Action', S: 'URI', URI: PDFString.of(a.url) }
        })
        page.node.addAnnot(pdf.context.register(annot))
      }
    }
    if (opts.comments) {
      const open = (b.threads ?? []).filter((t) => !t.resolved && t.comments.some((c) => !c.deleted))
      if (open.length) {
        const [pw, ph] = opts.page === 'fit' ? [595, 842] : SIZES[opts.page]
        const margin = 48
        const size = 10
        const lineH = 14
        let page = pdf.addPage([pw, ph])
        let y = ph - margin
        const line = (text: string, f = font, sz = size, indent = 0, color = rgb(0.15, 0.17, 0.2)): void => {
          for (const l of wrapText(pdfSafe(text), pw - margin * 2 - indent, (s) => f.widthOfTextAtSize(s, sz))) {
            if (y < margin) {
              page = pdf.addPage([pw, ph])
              y = ph - margin
            }
            page.drawText(l, { x: margin + indent, y, size: sz, font: f, color })
            y -= sz === size ? lineH : sz + 6
          }
        }
        line('Comments', bold, 18)
        y -= 6
        const groups = new Map<string, typeof open>()
        for (const t of open) {
          const p = threadPoint(t, b.nodes)
          const fr = frames.find((f) => {
            const r = frameRect(b, f.id)
            return r && p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h
          })
          const key = fr ? (fr.data as { title?: string }).title ?? 'Frame' : 'Elsewhere on the board'
          groups.set(key, [...(groups.get(key) ?? []), t])
        }
        for (const [title, list] of groups) {
          y -= 4
          line(title, bold, 12)
          for (const t of list) {
            const on = t.anchor.nodeId ? b.nodes.find((n) => n.id === t.anchor.nodeId) : undefined
            const onTitle = on ? (getNodeDef(on.type)?.toText(on.data).split('\n')[0] ?? '') : ''
            if (onTitle) line(`On "${onTitle}"`, font, size, 0, rgb(0.4, 0.43, 0.47))
            for (const c of t.comments) if (!c.deleted) line(`${c.author.name} (${c.createdAt.slice(0, 10)}): ${c.text}`, font, size, 10)
            y -= 6
          }
        }
      }
    }
    await window.pb.file.writeBytes(path, await pdf.save())
    notify('ok', 'PDF saved.', { label: 'Show file', run: () => void window.pb.app.showItemInFolder(path) })
  } catch (e) {
    fail(e)
  }
}

/** Board contents as Markdown, ordered top-to-bottom, left-to-right. */
export function boardToMarkdown(b: Board): string {
  const map = nodeMap(b)
  const nodes = [...b.nodes].filter((n) => n.type !== 'group')
  const pos = new Map(nodes.map((n) => [n.id, absolutePos(b, n.id, map)]))
  nodes.sort((a, c) => {
    const pa = pos.get(a.id)!
    const pc = pos.get(c.id)!
    return Math.abs(pa.y - pc.y) > 40 ? pa.y - pc.y : pa.x - pc.x
  })
  const out: string[] = [`# ${b.title}`, '']
  for (const n of nodes) {
    const d = n.data as any
    switch (n.type) {
      case 'title':
        if (d.text) out.push(`## ${d.text}`, '')
        break
      case 'frame':
        out.push(`## ${d.title || 'Frame'}`, '')
        break
      case 'note':
        out.push(tiptapToMarkdown(d.doc).trim(), '')
        break
      case 'sticky':
        if (d.text) out.push(`> ${d.text.replace(/\n/g, '\n> ')}`, '')
        break
      case 'todo':
        if (d.title) out.push(`**${d.title}**`, '')
        for (const t of d.items ?? []) out.push(`- [${t.done ? 'x' : ' '}] ${t.text}${t.due ? ` (due ${t.due.slice(0, 10)})` : ''}${t.tags?.length ? ' ' + t.tags.map((x: string) => '#' + x).join(' ') : ''}`)
        out.push('')
        break
      case 'kanban':
        if (d.title) out.push(`**${d.title}**`, '')
        for (const col of d.columns ?? []) {
          out.push(`- ${col.title}`)
          for (const t of col.cards ?? []) out.push(`  - [${t.done || col.doneColumn ? 'x' : ' '}] ${t.text}`)
        }
        out.push('')
        break
      case 'code':
        if (d.title) out.push(`**${d.title}**`, '')
        out.push('```' + (d.lang === 'enforce' ? 'c' : d.lang === 'plain' ? '' : d.lang), d.code, '```', '')
        break
      case 'book':
        out.push(`## ${d.title}`, '')
        for (const ch of d.chapters ?? []) out.push(`### ${ch.title}`, '', tiptapToMarkdown(ch.doc).trim(), '')
        break
      case 'link':
        out.push(`[${d.title || d.url}](${d.url})`, '')
        break
      default: {
        const def = getNodeDef(n.type)
        const text = def ? def.toText(d).trim() : ''
        if (text) out.push(text, '')
      }
    }
  }
  const comments = commentsMarkdown(b, (id) => {
    const n = map.get(id)
    const def = n && getNodeDef(n.type)
    return def && n ? def.toText(n.data).split('\n')[0].trim() || undefined : undefined
  })
  if (comments) out.push(comments)
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n'
}

export async function exportMarkdown(): Promise<void> {
  try {
    const b = current()
    const path = await window.pb.app.saveDialog(safeName(b.title) + '.md', [{ name: 'Markdown', extensions: ['md'] }])
    if (!path) return
    await window.pb.file.writeText(path, boardToMarkdown(b))
    notify('ok', 'Markdown saved.', { label: 'Show file', run: () => void window.pb.app.showItemInFolder(path) })
  } catch (e) {
    fail(e)
  }
}
