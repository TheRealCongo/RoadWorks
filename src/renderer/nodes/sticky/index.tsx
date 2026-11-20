import { useLayoutEffect, useRef } from 'react'
import { StickyNote } from 'lucide-react'
import { registerNode } from '../registry'
import { NODE_DEFAULTS } from '@shared/nodeDefaults'
import { LiveTextarea } from '../../ui/LiveInput'
import { focusSoon } from '../../canvas/pendingKeys'
import type { NodeViewProps } from '../types'

interface StickyData {
  text: string
  colorIdx: 1 | 2 | 3 | 4 | 5 | 6
}

function fitFont(len: number, w: number, h: number): number {
  // Shrink the font as text grows so it stays inside the note.
  const area = w * h
  const ideal = Math.sqrt(area / Math.max(len, 1)) * 0.95
  return Math.max(12, Math.min(30, ideal))
}

function StickyView({ node, editing, update }: NodeViewProps<StickyData>): JSX.Element {
  const ref = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => {
    if (editing) focusSoon(() => ref.current, (el) => (el as HTMLTextAreaElement).setSelectionRange(1e6, 1e6))
  }, [editing])
  const size = fitFont(node.data.text.length, node.w - 28, node.h - 28)
  return (
    <div className="pb-sticky" style={{ background: `var(--pb-sticky${node.data.colorIdx})`, fontSize: size }}>
      {editing ? (
        <LiveTextarea
          ref={ref}
          value={node.data.text}
          placeholder="Type…"
          takeTyped
          onValue={(v) => update((d) => { d.text = v }, 'text:' + node.id)}
        />
      ) : (
        <div className={`pb-sticky-text ${node.data.text ? '' : 'empty'}`}>{node.data.text || 'Double-click to write'}</div>
      )}
      <div className="pb-sticky-colors nodrag">
        {([1, 2, 3, 4, 5, 6] as const).map((i) => (
          <button
            key={i}
            title="Color"
            className={i === node.data.colorIdx ? 'on' : ''}
            style={{ background: `var(--pb-sticky${i})` }}
            onClick={(e) => {
              e.stopPropagation()
              update((d) => { d.colorIdx = i })
            }}
          />
        ))}
      </div>
    </div>
  )
}

let nextColor = 1
registerNode<StickyData>({
  type: 'sticky',
  label: 'Sticky note',
  icon: StickyNote,
  category: 'text',
  description: 'A short note on colored paper.',
  defaultSize: { w: 200, h: 200 },
  minSize: { w: 100, h: 80 },
  dataVersion: 1,
  bare: true,
  createData: NODE_DEFAULTS.sticky as () => StickyData,
  Component: StickyView,
  toText: (d) => d.text,
  fromDrop: () => null
})
void nextColor
