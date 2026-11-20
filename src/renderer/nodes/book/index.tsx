import { useState } from 'react'
import { BookOpen, Plus, Trash2, ChevronUp, ChevronDown, X } from 'lucide-react'
import type { JSONContent } from '@tiptap/react'
import { newId } from '@shared/ids'
import { registerNode } from '../registry'
import { LiveInput } from '../../ui/LiveInput'
import type { NodeViewProps } from '../types'
import { RichText, EMPTY_DOC } from '../../ui/RichText'
import { docToPlain } from '../text/docText'
import { confirmDialog } from '../../ui/dialogs'

interface Chapter {
  id: string
  title: string
  doc: JSONContent
}
interface BookData {
  title: string
  subtitle: string
  chapters: Chapter[]
}

function wordCount(d: BookData): number {
  return d.chapters.reduce((n, c) => n + docToPlain(c.doc).split(/\s+/).filter(Boolean).length, 0)
}

function BookCover({ node, openFocus }: NodeViewProps<BookData>): JSX.Element {
  const d = node.data
  return (
    <div className="pb-book" onDoubleClick={openFocus}>
      <div className="pb-book-spine" />
      <div className="pb-book-face">
        <div className="pb-book-title">{d.title || 'Untitled book'}</div>
        {d.subtitle && <div className="pb-book-sub">{d.subtitle}</div>}
        <div className="pb-book-meta">
          {d.chapters.length} chapter{d.chapters.length === 1 ? '' : 's'}, {wordCount(d).toLocaleString()} words
        </div>
        <ol className="pb-book-toc">
          {d.chapters.slice(0, 6).map((c) => (
            <li key={c.id}>{c.title || 'Untitled chapter'}</li>
          ))}
        </ol>
      </div>
    </div>
  )
}

function BookEditor({ node, update }: NodeViewProps<BookData>): JSX.Element {
  const d = node.data
  const [cur, setCur] = useState(d.chapters[0]?.id ?? '')
  const ch = d.chapters.find((c) => c.id === cur) ?? d.chapters[0]
  const add = (): void => {
    const id = newId()
    update((x) => { x.chapters.push({ id, title: `Chapter ${x.chapters.length + 1}`, doc: EMPTY_DOC }) })
    setCur(id)
  }
  const move = (id: string, dir: -1 | 1): void =>
    update((x) => {
      const i = x.chapters.findIndex((c) => c.id === id)
      const j = i + dir
      if (i < 0 || j < 0 || j >= x.chapters.length) return
      const [c] = x.chapters.splice(i, 1)
      x.chapters.splice(j, 0, c)
    })
  return (
    <div className="pb-book-editor">
      <aside>
        <LiveInput
          className="pb-book-edit-title"
          value={d.title}
          placeholder="Book title"
          onValue={(v) => update((x) => { x.title = v }, 'title')}
        />
        <LiveInput
          className="pb-book-edit-sub"
          value={d.subtitle}
          placeholder="Subtitle"
          onValue={(v) => update((x) => { x.subtitle = v }, 'subtitle')}
        />
        <div className="pb-book-chapters">
          {d.chapters.map((c, i) => (
            <div key={c.id} className={`pb-book-ch ${c.id === ch?.id ? 'on' : ''}`} onClick={() => setCur(c.id)}>
              <span className="num">{i + 1}</span>
              <span className="name">{c.title || 'Untitled chapter'}</span>
              <span className="tools">
                <button title="Move up" onClick={(e) => { e.stopPropagation(); move(c.id, -1) }}><ChevronUp size={13} /></button>
                <button title="Move down" onClick={(e) => { e.stopPropagation(); move(c.id, 1) }}><ChevronDown size={13} /></button>
                <button
                  title="Delete chapter"
                  onClick={async (e) => {
                    e.stopPropagation()
                    if (await confirmDialog(`Delete “${c.title || 'Untitled chapter'}”?`, { okLabel: 'Delete', danger: true, body: 'You can undo this with Ctrl+Z.' }))
                      update((x) => { x.chapters = x.chapters.filter((y) => y.id !== c.id) })
                  }}
                >
                  <Trash2 size={13} />
                </button>
              </span>
            </div>
          ))}
        </div>
        <button className="pb-btn" onClick={add}>
          <Plus size={14} /> Add chapter
        </button>
      </aside>
      <main>
        {ch ? (
          <>
            <LiveInput
              key={'t' + ch.id}
              className="pb-book-ch-title"
              value={ch.title}
              placeholder="Chapter title"
              onValue={(v) => update((x) => { const c = x.chapters.find((y) => y.id === ch.id); if (c) c.title = v }, 'chtitle:' + ch.id)}
            />
            <RichText
              key={ch.id}
              className="pb-book-page"
              doc={ch.doc}
              editable
              toolbar
              placeholder="Start writing…"
              onChange={(doc) => update((x) => { const c = x.chapters.find((y) => y.id === ch.id); if (c) c.doc = doc }, 'chdoc:' + ch.id)}
            />
          </>
        ) : (
          <div className="pb-empty">
            <p>This book has no chapters yet.</p>
            <button className="pb-btn primary" onClick={add}>
              <Plus size={14} /> Add the first chapter
            </button>
          </div>
        )}
      </main>
    </div>
  )
}

registerNode<BookData>({
  type: 'book',
  label: 'Book',
  icon: BookOpen,
  category: 'text',
  description: 'A long document split into chapters, such as a design doc or a briefing.',
  defaultSize: { w: 220, h: 290 },
  minSize: { w: 160, h: 200 },
  dataVersion: 1,
  bare: true,
  editable: false,
  createData: () => ({ title: 'Untitled book', subtitle: '', chapters: [{ id: newId(), title: 'Chapter 1', doc: EMPTY_DOC }] }),
  Component: BookCover,
  FocusEditor: BookEditor,
  toText: (d) => [d.title, d.subtitle, ...d.chapters.map((c) => c.title + '\n' + docToPlain(c.doc))].join('\n')
})

void X
