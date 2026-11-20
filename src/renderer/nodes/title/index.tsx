import { useLayoutEffect, useRef } from 'react'
import { Heading } from 'lucide-react'
import { registerNode } from '../registry'
import { NODE_DEFAULTS } from '@shared/nodeDefaults'
import { LiveInput } from '../../ui/LiveInput'
import { focusSoon } from '../../canvas/pendingKeys'
import type { NodeViewProps } from '../types'

interface TitleData {
  text: string
  size: 1 | 2 | 3
  align: 'left' | 'center'
}

function TitleView({ node, editing, update, selected }: NodeViewProps<TitleData>): JSX.Element {
  const ref = useRef<HTMLInputElement>(null)
  useLayoutEffect(() => {
    if (editing) focusSoon(() => ref.current)
  }, [editing])
  return (
    <div className={`pb-title size-${node.data.size} align-${node.data.align}`}>
      {editing ? (
        <LiveInput
          ref={ref}
          value={node.data.text}
          placeholder="Title"
          takeTyped
          onValue={(v) => update((d) => { d.text = v }, 'text:' + node.id)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
          }}
        />
      ) : (
        <h1>{node.data.text || 'Title'}</h1>
      )}
      {selected && !editing && (
        <div className="pb-title-tools nodrag">
          {([1, 2, 3] as const).map((s) => (
            <button key={s} className={s === node.data.size ? 'on' : ''} onClick={() => update((d) => { d.size = s })}>
              {['L', 'M', 'S'][s - 1]}
            </button>
          ))}
          <button className={node.data.align === 'center' ? 'on' : ''} onClick={() => update((d) => { d.align = d.align === 'center' ? 'left' : 'center' })}>
            ≡
          </button>
        </div>
      )}
    </div>
  )
}

registerNode<TitleData>({
  type: 'title',
  label: 'Title',
  icon: Heading,
  category: 'text',
  description: 'A large heading to label an area.',
  defaultSize: { w: 420, h: 72 },
  minSize: { w: 120, h: 40 },
  dataVersion: 1,
  bare: true,
  createData: NODE_DEFAULTS.title as () => TitleData,
  Component: TitleView,
  toText: (d) => d.text
})
