import { useState } from 'react'
import { Frame, Group, ArrowDownWideNarrow } from 'lucide-react'
import { registerNode } from '../registry'
import type { NodeViewProps } from '../types'
import { ContextMenu, type MenuItem, type MenuState } from '../../ui/Menu'
import type { SmartArrange } from '../../features/arrange/smartFrames'
import { SORT_LABELS } from '../../features/arrange/arrangeActions'
import type { SortKey } from '@shared/arrange'

interface FrameData {
  title: string
  /** Smart frame: keeps its children arranged this way. */
  arrange?: SmartArrange
}

const MODE_LABELS: Record<string, string> = { grid: 'Grid', row: 'Row', column: 'Column', pack: 'Pack', flow: 'Flow' }

export function smartLabel(a: SmartArrange | undefined): string {
  if (!a) return 'Off'
  if (a.mode === 'sort') return `Sorted by ${SORT_LABELS[a.sortBy ?? 'title']}`
  return MODE_LABELS[a.mode] ?? a.mode
}

function autoMenu(cur: SmartArrange | undefined, set: (a: SmartArrange | undefined) => void): MenuItem[] {
  const is = (a: SmartArrange): boolean => !!cur && cur.mode === a.mode && cur.sortBy === a.sortBy
  const modes: SmartArrange[] = [{ mode: 'grid' }, { mode: 'row' }, { mode: 'column' }, { mode: 'pack' }]
  const keys: SortKey[] = ['type', 'tag', 'status', 'priority', 'due', 'title', 'color']
  return [
    { label: 'Off', checked: !cur, run: () => set(undefined) },
    { separator: true },
    ...modes.map((m) => ({ label: MODE_LABELS[m.mode], checked: is(m), run: () => set(m) })),
    { separator: true },
    ...keys.map((k) => ({ label: `Sort by ${SORT_LABELS[k]}`, checked: is({ mode: 'sort', sortBy: k }), run: () => set({ mode: 'sort', sortBy: k }) }))
  ]
}

function FrameView({ node, update, selected }: NodeViewProps<FrameData>): JSX.Element {
  const [editing, setEditing] = useState(false)
  const [menu, setMenu] = useState<MenuState | null>(null)
  const smart = node.data.arrange
  return (
    <div className={`pb-frame ${selected ? 'is-selected' : ''}`}>
      <div className="pb-frame-title" onDoubleClick={(e) => { e.stopPropagation(); setEditing(true) }}>
        {(selected || smart) && !editing && (
          <button
            className={`pb-frame-auto nodrag ${smart ? 'on' : ''}`}
            title={`Auto-arrange: ${smartLabel(smart)}`}
            aria-label={`Auto-arrange: ${smartLabel(smart)}`}
            onClick={(e) => {
              e.stopPropagation()
              const r = e.currentTarget.getBoundingClientRect()
              setMenu({ x: r.left, y: r.bottom + 4, items: autoMenu(smart, (a) => update((d) => { if (a) d.arrange = a; else delete d.arrange })) })
            }}
          >
            <ArrowDownWideNarrow size={13} />
          </button>
        )}
        {editing ? (
          <input
            className="nodrag"
            autoFocus
            defaultValue={node.data.title}
            onBlur={(e) => {
              const v = e.currentTarget.value.trim() || 'Frame'
              update((d) => { d.title = v })
              setEditing(false)
            }}
            onKeyDown={(e) => {
              e.stopPropagation()
              if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur()
            }}
          />
        ) : (
          <span>{node.data.title || 'Frame'}</span>
        )}
      </div>
      <ContextMenu menu={menu} onClose={() => setMenu(null)} />
    </div>
  )
}

registerNode<FrameData>({
  type: 'frame',
  label: 'Frame',
  icon: Frame,
  category: 'layout',
  description: 'A titled area. Frames become pages when you export a PDF.',
  defaultSize: { w: 640, h: 420 },
  minSize: { w: 160, h: 100 },
  dataVersion: 1,
  bare: true,
  editable: false,
  createData: () => ({ title: 'Frame' }),
  Component: FrameView,
  toText: (d) => d.title ?? ''
})

function GroupView({ selected }: NodeViewProps<Record<string, never>>): JSX.Element {
  return <div className={`pb-group ${selected ? 'is-selected' : ''}`} />
}

registerNode({
  type: 'group',
  label: 'Group',
  icon: Group,
  category: 'layout',
  description: 'Moves its contents together.',
  defaultSize: { w: 300, h: 200 },
  dataVersion: 1,
  bare: true,
  hidden: true,
  editable: false,
  createData: () => ({}),
  Component: GroupView,
  toText: () => ''
})
