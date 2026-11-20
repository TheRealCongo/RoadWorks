import { StickyNote as NoteIcon, FileText } from 'lucide-react'
import type { JSONContent } from '@tiptap/react'
import { registerNode } from '../registry'
import { NODE_DEFAULTS } from '@shared/nodeDefaults'
import type { NodeViewProps } from '../types'
import { RichText } from '../../ui/RichText'
import { docToPlain, plainToDoc } from '../text/docText'

interface NoteData {
  doc: JSONContent
}

function NoteView({ node, editing, update }: NodeViewProps<NoteData>): JSX.Element {
  return (
    <div className="pb-note">
      <RichText
        doc={node.data.doc}
        editable={editing}
        autoFocus
        toolbar
        placeholder="Write a note…"
        onChange={(doc) => update((d) => { d.doc = doc }, 'text:' + node.id)}
      />
    </div>
  )
}

registerNode<NoteData>({
  type: 'note',
  label: 'Note',
  icon: FileText,
  category: 'text',
  description: 'Rich text with headings, lists, checklists, tables and links.',
  defaultSize: { w: 300, h: 220 },
  minSize: { w: 140, h: 60 },
  dataVersion: 1,
  createData: NODE_DEFAULTS.note,
  Component: NoteView,
  toText: (d) => docToPlain(d.doc),
  dropPriority: 0,
  fromDrop: (f) => (f.text !== undefined ? { doc: plainToDoc(f.text) } : null)
})

void NoteIcon
