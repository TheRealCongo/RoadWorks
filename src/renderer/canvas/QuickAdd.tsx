import { useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { allNodeDefs, CATEGORY_LABELS } from '../nodes/registry'
import { addBoardPortal, addNodeOfType } from './actions'

export interface QuickAddState {
  screen: { x: number; y: number }
  flow: { x: number; y: number }
}

export function QuickAdd({ state, onClose }: { state: QuickAddState; onClose: () => void }): JSX.Element {
  const [q, setQ] = useState('')
  const [idx, setIdx] = useState(0)
  const items = useMemo(() => {
    const defs = allNodeDefs().filter((d) => !d.hidden || d.type === 'frame' || d.type === 'board')
    const ql = q.trim().toLowerCase()
    return defs.filter((d) => !ql || d.label.toLowerCase().includes(ql) || d.description.toLowerCase().includes(ql) || d.type.includes(ql))
  }, [q])
  const pick = (type: string): void => {
    onClose()
    if (type === 'board') addBoardPortal('New board', state.flow)
    else addNodeOfType(type, state.flow)
  }
  const left = Math.min(state.screen.x, window.innerWidth - 300)
  const top = Math.min(state.screen.y, window.innerHeight - 380)
  return createPortal(
    <div className="pb-quickadd-backdrop" onMouseDown={onClose}>
      <div className="pb-quickadd" style={{ left, top }} onMouseDown={(e) => e.stopPropagation()}>
        <input
          autoFocus
          placeholder="Add a node…"
          value={q}
          onChange={(e) => {
            setQ(e.target.value)
            setIdx(0)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') onClose()
            else if (e.key === 'ArrowDown') {
              e.preventDefault()
              setIdx((i) => Math.min(items.length - 1, i + 1))
            } else if (e.key === 'ArrowUp') {
              e.preventDefault()
              setIdx((i) => Math.max(0, i - 1))
            } else if (e.key === 'Enter' && items[idx]) pick(items[idx].type)
          }}
        />
        <div className="pb-quickadd-list">
          {items.map((d, i) => (
            <button key={d.type} className={i === idx ? 'on' : ''} onMouseEnter={() => setIdx(i)} onClick={() => pick(d.type)}>
              <d.icon size={16} />
              <span className="name">{d.label}</span>
              <span className="cat">{CATEGORY_LABELS[d.category]}</span>
            </button>
          ))}
          {items.length === 0 && <div className="pb-empty-small">Nothing matches “{q}”.</div>}
        </div>
      </div>
    </div>,
    document.body
  )
}
