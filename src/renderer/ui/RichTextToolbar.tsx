import type { Editor } from '@tiptap/react'
import { useEditorState } from '@tiptap/react'
import { promptText } from './dialogs'
import { Bold, Italic, Strikethrough, Code, Heading1, Heading2, Heading3, List, ListOrdered, ListChecks, Quote, SquareCode, Link2, Table, Minus } from 'lucide-react'

export function RichTextToolbar({ editor }: { editor: Editor }): JSX.Element {
  const st = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      bold: e.isActive('bold'),
      italic: e.isActive('italic'),
      strike: e.isActive('strike'),
      code: e.isActive('code'),
      h1: e.isActive('heading', { level: 1 }),
      h2: e.isActive('heading', { level: 2 }),
      h3: e.isActive('heading', { level: 3 }),
      bullet: e.isActive('bulletList'),
      ordered: e.isActive('orderedList'),
      task: e.isActive('taskList'),
      quote: e.isActive('blockquote'),
      block: e.isActive('codeBlock'),
      link: e.isActive('link')
    })
  })
  const b = (on: boolean, title: string, run: () => void, icon: JSX.Element): JSX.Element => (
    <button
      className={on ? 'on' : ''}
      title={title}
      onMouseDown={(e) => {
        e.preventDefault()
        run()
      }}
    >
      {icon}
    </button>
  )
  const c = () => editor.chain().focus()
  return (
    <div className="pb-rt-toolbar nodrag">
      {b(st.bold, 'Bold (Ctrl+B)', () => c().toggleBold().run(), <Bold size={14} />)}
      {b(st.italic, 'Italic (Ctrl+I)', () => c().toggleItalic().run(), <Italic size={14} />)}
      {b(st.strike, 'Strikethrough', () => c().toggleStrike().run(), <Strikethrough size={14} />)}
      {b(st.code, 'Inline code', () => c().toggleCode().run(), <Code size={14} />)}
      <span className="sep" />
      {b(st.h1, 'Heading 1', () => c().toggleHeading({ level: 1 }).run(), <Heading1 size={14} />)}
      {b(st.h2, 'Heading 2', () => c().toggleHeading({ level: 2 }).run(), <Heading2 size={14} />)}
      {b(st.h3, 'Heading 3', () => c().toggleHeading({ level: 3 }).run(), <Heading3 size={14} />)}
      <span className="sep" />
      {b(st.bullet, 'Bulleted list', () => c().toggleBulletList().run(), <List size={14} />)}
      {b(st.ordered, 'Numbered list', () => c().toggleOrderedList().run(), <ListOrdered size={14} />)}
      {b(st.task, 'Checklist', () => c().toggleTaskList().run(), <ListChecks size={14} />)}
      {b(st.quote, 'Quote', () => c().toggleBlockquote().run(), <Quote size={14} />)}
      {b(st.block, 'Code block', () => c().toggleCodeBlock().run(), <SquareCode size={14} />)}
      {b(false, 'Divider', () => c().setHorizontalRule().run(), <Minus size={14} />)}
      {b(false, 'Table', () => c().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(), <Table size={14} />)}
      {b(st.link, 'Link', () => {
        if (st.link) return void c().unsetLink().run()
        void promptText('Link address', { value: 'https://', okLabel: 'Add link' }).then((url) => {
          if (url && /^https?:\/\//i.test(url)) c().setLink({ href: url }).run()
        })
      }, <Link2 size={14} />)}
    </div>
  )
}
