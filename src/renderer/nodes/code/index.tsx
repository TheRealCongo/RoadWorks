import { useEffect, useRef, useState } from 'react'
import { Code2, Copy, Check, WrapText } from 'lucide-react'
import { EditorView, keymap, lineNumbers, highlightActiveLine, drawSelection } from '@codemirror/view'
import { Compartment, EditorState } from '@codemirror/state'
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands'
import { syntaxHighlighting, indentOnInput, bracketMatching } from '@codemirror/language'
import { classHighlighter } from '@lezer/highlight'
import type { AssetInfo } from '@shared/api'
import { registerNode } from '../registry'
import { NODE_DEFAULTS } from '@shared/nodeDefaults'
import { LiveInput } from '../../ui/LiveInput'
import { focusSoon } from '../../canvas/pendingKeys'
import type { NodeViewProps } from '../types'
import { LANGUAGES, langById, langForExt } from './languages'

interface CodeData {
  title: string
  lang: string
  code: string
  wrap: boolean
  /** A dropped source file whose text is loaded on first render. */
  pendingAsset?: AssetInfo
}

function CodeView({ node, editing, update, updateQuiet, setEditing }: NodeViewProps<CodeData>): JSX.Element {
  const host = useRef<HTMLDivElement>(null)
  const view = useRef<EditorView | null>(null)
  const comp = useRef({ lang: new Compartment(), editable: new Compartment(), wrap: new Compartment() })
  const lastCode = useRef(node.data.code)
  const updateRef = useRef(update)
  updateRef.current = update
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    const c = comp.current
    const v = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        doc: node.data.code,
        extensions: [
          lineNumbers(),
          history(),
          drawSelection(),
          highlightActiveLine(),
          indentOnInput(),
          bracketMatching(),
          syntaxHighlighting(classHighlighter),
          keymap.of([...defaultKeymap, ...historyKeymap, indentWithTab]),
          c.lang.of(langById(node.data.lang).load()),
          c.editable.of(EditorView.editable.of(false)),
          c.wrap.of(node.data.wrap ? EditorView.lineWrapping : []),
          EditorView.updateListener.of((u) => {
            if (!u.docChanged) return
            const text = u.state.doc.toString()
            lastCode.current = text
            updateRef.current((d) => { d.code = text }, 'code:' + node.id)
          }),
          EditorView.domEventHandlers({
            keydown: (e) => {
              if (e.key === 'Escape') setEditing(false)
              e.stopPropagation()
              return false
            }
          })
        ]
      })
    })
    view.current = v
    return () => v.destroy()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    const a = node.data.pendingAsset
    if (!a) return
    void fetch(window.pb.asset.url(a.id, a.ext))
      .then((r) => r.text())
      .then((text) => updateQuiet((n) => {
        n.data.code = text
        delete n.data.pendingAsset
      }))
      .catch(() => updateQuiet((n) => { delete n.data.pendingAsset }))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [node.data.pendingAsset])

  useEffect(() => {
    view.current?.dispatch({ effects: comp.current.lang.reconfigure(langById(node.data.lang).load()) })
  }, [node.data.lang])
  useEffect(() => {
    view.current?.dispatch({ effects: comp.current.wrap.reconfigure(node.data.wrap ? EditorView.lineWrapping : []) })
  }, [node.data.wrap])
  useEffect(() => {
    const v = view.current
    if (!v) return
    v.dispatch({ effects: comp.current.editable.reconfigure(EditorView.editable.of(editing)) })
    if (editing) focusSoon(() => v.contentDOM)
  }, [editing])
  useEffect(() => {
    const v = view.current
    if (!v || node.data.code === lastCode.current) return
    lastCode.current = node.data.code
    v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: node.data.code } })
  }, [node.data.code])

  return (
    <div className="pb-code">
      <div className="pb-code-head">
        <LiveInput
          className="pb-code-title nodrag"
          value={node.data.title}
          placeholder="Untitled snippet"
          onValue={(v) => update((d) => { d.title = v }, 'title:' + node.id)}
          onKeyDown={(e) => e.stopPropagation()}
        />
        <select className="nodrag" value={node.data.lang} onChange={(e) => { const v = e.target.value; update((d) => { d.lang = v }) }}>
          {LANGUAGES.map((l) => (
            <option key={l.id} value={l.id}>
              {l.label}
            </option>
          ))}
        </select>
        <button className={`nodrag pb-icon-btn ${node.data.wrap ? 'on' : ''}`} title="Wrap lines" onClick={() => update((d) => { d.wrap = !d.wrap })}>
          <WrapText size={14} />
        </button>
        <button
          className="nodrag pb-icon-btn"
          title="Copy code"
          onClick={() => {
            void navigator.clipboard.writeText(node.data.code)
            setCopied(true)
            setTimeout(() => setCopied(false), 1200)
          }}
        >
          {copied ? <Check size={14} /> : <Copy size={14} />}
        </button>
      </div>
      <div ref={host} className={`pb-code-host ${editing ? 'nowheel' : ''}`} />
    </div>
  )
}

registerNode<CodeData>({
  type: 'code',
  label: 'Code',
  icon: Code2,
  category: 'text',
  description: 'A code snippet with highlighting for Enforce Script, C#, Python and more.',
  defaultSize: { w: 460, h: 280 },
  minSize: { w: 220, h: 120 },
  dataVersion: 1,
  createData: NODE_DEFAULTS.code as () => CodeData,
  Component: CodeView,
  toText: (d) => [d.title, d.code].filter(Boolean).join('\n'),
  dropPriority: 5,
  fromDrop: (f) => {
    if (!f.asset) return null
    const lang = langForExt(f.asset.ext)
    if (!lang || f.asset.size > 200_000) return null
    // The text is loaded after creation (see code/loadDropped in the drop pipeline).
    return { title: f.name, lang, code: '', wrap: false, pendingAsset: f.asset }
  }
})
