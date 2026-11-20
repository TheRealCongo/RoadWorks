import { useEffect, useState } from 'react'
import { formatDistanceToNow } from 'date-fns'
import type { SnapshotInfo } from '@shared/api'
import type { Board } from '@shared/model'
import { useWorkspace } from '../../store/workspace'
import { notify } from '../../store/notices'
import { useSidePanel } from '../../ui/sidePanels'

/** Version history: a docked pane beside the canvas. Opening it takes a snapshot, then lists them for this board. */
export function HistoryPanel(): JSX.Element | null {
  const boardId = useWorkspace((s) => s.currentBoardId)
  const board = useWorkspace((s) => (s.currentBoardId ? s.boards[s.currentBoardId] : null))
  const [list, setList] = useState<SnapshotInfo[] | null>(null)
  const [sel, setSel] = useState<string | null>(null)
  const [preview, setPreview] = useState<Board | null>(null)
  useEffect(() => {
    if (!boardId) return
    setList(null)
    setPreview(null)
    setSel(null)
    void (async () => {
      const b = useWorkspace.getState().boards[boardId]
      await window.pb.snapshot.take(b)
      setList(await window.pb.snapshot.list(boardId))
    })()
  }, [boardId])
  useEffect(() => {
    if (!sel || !boardId) return
    void window.pb.snapshot.read(boardId, sel).then(setPreview)
  }, [sel, boardId])
  if (!board) return null
  const restore = (): void => {
    if (!preview) return
    useWorkspace.getState().change(board.id, (b) => {
      b.title = preview.title
      b.nodes = preview.nodes
      b.edges = preview.edges
      b.strokes = preview.strokes
      b.frameOrder = preview.frameOrder ?? []
    })
    notify('ok', 'Board restored. Press Ctrl+Z to undo the restore.')
    useSidePanel.getState().hide()
  }
  return (
    <div className="pb-history">
      <p className="pb-history-hint">RoadWorks keeps a snapshot of “{board.title}” every 10 minutes while you work: all from the last day, one a day for a month, then one a week.</p>
      <div className="section-head">Snapshots</div>
      <div className="pb-history-list">
        {list === null && <div className="pb-empty-small">Loading…</div>}
        {list?.length === 0 && <div className="pb-empty-small">No snapshots yet.</div>}
        {list?.map((s) => (
          <button key={s.file} className={sel === s.file ? 'on' : ''} onClick={() => setSel(s.file)}>
            <span className="when">{formatDistanceToNow(new Date(s.time), { addSuffix: true })}</span>
            <span className="time">{new Date(s.time).toLocaleString()}</span>
          </button>
        ))}
      </div>
      <div className="section-head">Compare</div>
      <div className="pb-history-preview">
        {preview ? (
          <>
            <h3>{preview.title}</h3>
            <ul>
              <li>{preview.nodes.length} items (now {board.nodes.length})</li>
              <li>{preview.edges.length} connections (now {board.edges.length})</li>
              <li>{preview.strokes.length} drawings (now {board.strokes.length})</li>
            </ul>
            <button className="btn primary" onClick={restore}>
              Restore this version
            </button>
          </>
        ) : (
          <div className="pb-empty-small">Pick a snapshot to compare it with the board now.</div>
        )}
      </div>
    </div>
  )
}
