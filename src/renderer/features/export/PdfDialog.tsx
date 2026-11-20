import { useState } from 'react'
import { create } from 'zustand'
import { Modal } from '../../ui/dialogs'
import { exportPdf, orderedFrames, type PdfOptions } from './exporters'
import { useWorkspace } from '../../store/workspace'
import { ChevronUp, ChevronDown } from 'lucide-react'

export const usePdfDialog = create<{ open: boolean; show(): void; hide(): void }>((set) => ({
  open: false,
  show: () => set({ open: true }),
  hide: () => set({ open: false })
}))

export function PdfDialog(): JSX.Element | null {
  const { open, hide } = usePdfDialog()
  const board = useWorkspace((s) => (s.currentBoardId ? s.boards[s.currentBoardId] : null))
  const [o, setO] = useState<PdfOptions>({ page: 'fit', landscape: true, titlePage: false, wholeBoard: false, comments: false })
  if (!open || !board) return null
  const frames = orderedFrames(board)
  const move = (id: string, dir: -1 | 1): void => {
    const ids = frames.map((f) => f.id)
    const i = ids.indexOf(id)
    const j = i + dir
    if (j < 0 || j >= ids.length) return
    ;[ids[i], ids[j]] = [ids[j], ids[i]]
    useWorkspace.getState().change(board.id, (b) => { b.frameOrder = ids })
  }
  return (
    <Modal title="Export PDF" onClose={hide}>
      {frames.length === 0 ? (
        <p className="pb-modal-hint">This board has no frames, so the whole board goes on one page. Add frames (Ctrl+Shift+F wraps the selection) to get one page per frame.</p>
      ) : (
        <>
          <label className="pb-check-row">
            <input type="radio" checked={!o.wholeBoard} onChange={() => setO({ ...o, wholeBoard: false })} />
            <span><strong>One page per frame</strong> <small>in this order:</small></span>
          </label>
          {!o.wholeBoard && (
            <ol className="pb-frame-order">
              {frames.map((f) => (
                <li key={f.id}>
                  <span>{(f.data as { title?: string }).title || 'Frame'}</span>
                  <button className="pb-icon-btn" onClick={() => move(f.id, -1)} aria-label="Move up"><ChevronUp size={14} /></button>
                  <button className="pb-icon-btn" onClick={() => move(f.id, 1)} aria-label="Move down"><ChevronDown size={14} /></button>
                </li>
              ))}
            </ol>
          )}
          <label className="pb-check-row">
            <input type="radio" checked={o.wholeBoard} onChange={() => setO({ ...o, wholeBoard: true })} />
            <span><strong>The whole board on one page</strong></span>
          </label>
        </>
      )}
      <label className="pb-field">
        <span>Page size</span>
        <select value={o.page} onChange={(e) => setO({ ...o, page: e.target.value as PdfOptions['page'] })}>
          <option value="fit">Fit to content</option>
          <option value="a4">A4</option>
          <option value="letter">Letter</option>
        </select>
      </label>
      {o.page !== 'fit' && (
        <label className="pb-check-row">
          <input type="checkbox" checked={o.landscape} onChange={(e) => setO({ ...o, landscape: e.target.checked })} />
          <span><strong>Landscape</strong></span>
        </label>
      )}
      <label className="pb-check-row">
        <input type="checkbox" checked={o.titlePage} onChange={(e) => setO({ ...o, titlePage: e.target.checked })} />
        <span><strong>Add a title page</strong> <small>with the board name and today’s date</small></span>
      </label>
      {(board.threads ?? []).some((t) => !t.resolved) && (
        <label className="pb-check-row">
          <input type="checkbox" checked={!!o.comments} onChange={(e) => setO({ ...o, comments: e.target.checked })} />
          <span><strong>Add a comments appendix</strong> <small>open comments, grouped by frame</small></span>
        </label>
      )}
      <div className="pb-modal-actions">
        <button onClick={hide}>Cancel</button>
        <button className="primary" onClick={() => { hide(); void exportPdf(o) }}>Export PDF</button>
      </div>
    </Modal>
  )
}
