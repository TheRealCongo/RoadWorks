import { useEffect, useRef } from 'react'
import { EditorContent, useEditor, type JSONContent } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { TaskList } from '@tiptap/extension-task-list'
import { TaskItem } from '@tiptap/extension-task-item'
import { TableKit } from '@tiptap/extension-table'
import { Placeholder } from '@tiptap/extensions'
import { RichTextToolbar } from './RichTextToolbar'
import { focusSoon, takePendingKeys } from '../canvas/pendingKeys'

export const EMPTY_DOC: JSONContent = { type: 'doc', content: [{ type: 'paragraph' }] }

/** Drops empty text nodes (ProseMirror rejects them) so bad stored content still opens. */
export function sanitizeDoc(d: JSONContent | null | undefined): JSONContent {
  if (!d || typeof d !== 'object' || d.type !== 'doc') return EMPTY_DOC
  const clean = (n: JSONContent): JSONContent | null => {
    if (n.type === 'text') return typeof n.text === 'string' && n.text.length > 0 ? n : null
    if (!Array.isArray(n.content)) return n
    const content = n.content.map(clean).filter(Boolean) as JSONContent[]
    return { ...n, content }
  }
  const out = clean(d)!
  if (!out.content || out.content.length === 0) return EMPTY_DOC
  return out
}

interface Props {
  doc: JSONContent | null | undefined
  editable: boolean
  onChange(doc: JSONContent): void
  placeholder?: string
  className?: string
  toolbar?: boolean
  autoFocus?: boolean
  onHeight?(h: number): void
}

export function RichText({ doc, editable, onChange, placeholder, className, toolbar, autoFocus, onHeight }: Props): JSX.Element {
  // The `doc` this editor last looked at, and every document it has handed to onChange. The page gives the text back
  // a moment later, and when keys come faster than it redraws, what comes back can be older than what is in the editor.
  const seen = useRef<JSONContent | null | undefined>(doc)
  const emitted = useRef(new WeakSet<object>())
  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange
  const hostRef = useRef<HTMLDivElement>(null)

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        link: { openOnClick: false, autolink: true, linkOnPaste: true, HTMLAttributes: { rel: 'noopener noreferrer' } }
      }),
      TaskList,
      TaskItem.configure({ nested: true }),
      TableKit.configure({ table: { resizable: false } }),
      Placeholder.configure({ placeholder: placeholder ?? 'Write something…' })
    ],
    content: sanitizeDoc(doc),
    editable,
    immediatelyRender: true,
    onFocus: ({ editor: ed }) => {
      const pending = takePendingKeys()
      if (pending) ed.commands.insertContent(pending.replace(/\n/g, ' '))
    },
    onUpdate: ({ editor: ed }) => {
      // Only real edits write back. A read-only editor still runs normalising plugins (TipTap's
      // trailing paragraph after a final list), which must not become undo steps or saves.
      if (!ed.isEditable) return
      const json = ed.getJSON()
      emitted.current.add(json)
      onChangeRef.current(json)
    }
  })

  useEffect(() => {
    if (!editor) return
    editor.setEditable(editable)
    if (editable && autoFocus) {
      focusSoon(
        () => editor.view.dom as HTMLElement,
        () => {
          editor.commands.focus('end')
          const pending = takePendingKeys()
          if (pending) editor.commands.insertContent(pending.replace(/\n/g, ' '))
        }
      )
    }
  }, [editor, editable, autoFocus])

  // External changes (undo, snapshot restore) replace the content.
  useEffect(() => {
    if (!editor || doc === seen.current) return
    seen.current = doc
    // Text this editor typed itself (even an older step of it) is not an outside change: the editor is already there.
    if (doc && emitted.current.has(doc)) return
    editor.commands.setContent(sanitizeDoc(doc), { emitUpdate: false })
  }, [editor, doc])

  useEffect(() => {
    if (!onHeight || !hostRef.current) return
    const el = hostRef.current
    const ro = new ResizeObserver(() => onHeight(el.scrollHeight))
    ro.observe(el)
    return () => ro.disconnect()
  }, [onHeight])

  // Ctrl+click opens links even while reading.
  const onClick = (e: React.MouseEvent): void => {
    const a = (e.target as HTMLElement).closest('a')
    if (a && (e.ctrlKey || e.metaKey || !editable)) {
      e.preventDefault()
      const href = a.getAttribute('href')
      if (href && /^https?:/i.test(href)) void window.pb.app.openExternal(href)
    }
  }

  return (
    <div className={`pb-rich ${className ?? ''} ${editable ? 'is-editable' : ''}`} onClick={onClick}>
      {toolbar && editable && editor && <RichTextToolbar editor={editor} />}
      <div ref={hostRef} className="pb-rich-host">
        <EditorContent editor={editor} />
      </div>
    </div>
  )
}
