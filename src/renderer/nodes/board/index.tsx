import { LayoutGrid, ArrowUpRight } from 'lucide-react'
import { registerNode } from '../registry'
import type { NodeViewProps } from '../types'
import { useWorkspace } from '../../store/workspace'

interface BoardData {
  boardId: string
}

function BoardPortal({ node }: NodeViewProps<BoardData>): JSX.Element {
  const target = useWorkspace((s) => s.boards[node.data.boardId])
  const archived = useWorkspace((s) => s.meta?.archived.includes(node.data.boardId))
  const children = useWorkspace((s) => (target ? Object.values(s.boards).filter((b) => b.parentBoardId === target.id).length : 0))
  if (!target) {
    return (
      <div className="pb-portal missing">
        <LayoutGrid size={22} />
        <div className="pb-portal-title">Board deleted</div>
      </div>
    )
  }
  const nodes = target.nodes.length
  return (
    <div className="pb-portal">
      <div className="pb-portal-mini" aria-hidden>
        {target.nodes.slice(0, 12).map((n) => (
          <span key={n.id} style={{ background: n.color ?? 'var(--pb-node)' }} />
        ))}
      </div>
      <div className="pb-portal-foot">
        <LayoutGrid size={16} />
        <div className="pb-portal-title">{target.title}</div>
        <button
          className="nodrag pb-icon-btn"
          title="Open board"
          onClick={() => {
            const s = useWorkspace.getState()
            if (s.meta?.archived.includes(target.id)) s.restoreBoard(target.id)
            s.navigate(target.id)
          }}
        >
          <ArrowUpRight size={15} />
        </button>
      </div>
      <div className="pb-portal-meta">
        {nodes === 0 ? 'Empty' : `${nodes} item${nodes === 1 ? '' : 's'}`}
        {children > 0 && `, ${children} board${children === 1 ? '' : 's'}`}
        {archived && ', archived'}
      </div>
    </div>
  )
}

registerNode<BoardData>({
  type: 'board',
  label: 'Board',
  icon: LayoutGrid,
  category: 'layout',
  description: 'A board inside this board. Double-click to open it.',
  defaultSize: { w: 220, h: 170 },
  minSize: { w: 160, h: 120 },
  dataVersion: 1,
  hidden: true,
  editable: false,
  createData: () => ({ boardId: '' }),
  Component: BoardPortal,
  toText: (d) => {
    const b = useWorkspace.getState().boards[d.boardId]
    return b ? b.title : 'Board'
  }
})
