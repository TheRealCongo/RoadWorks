import type { JSONContent } from '@tiptap/react'

/** Plain text of a TipTap document (block texts on separate lines). */
export function docToPlain(doc: JSONContent | null | undefined): string {
  if (!doc) return ''
  const out: string[] = []
  const walk = (n: JSONContent, prefix = ''): void => {
    if (n.type === 'text') return
    const inline = (n.content ?? []).filter((c) => c.type === 'text' || c.type === 'hardBreak')
    const block = (n.content ?? []).filter((c) => c.type !== 'text' && c.type !== 'hardBreak')
    if (inline.length) out.push(prefix + inline.map((c) => (c.type === 'hardBreak' ? ' ' : c.text ?? '')).join(''))
    for (const c of block) {
      const p = c.type === 'taskItem' ? (c.attrs?.checked ? '[x] ' : '[ ] ') : c.type === 'listItem' ? '- ' : ''
      walk(c, p)
    }
  }
  walk(doc)
  return out.join('\n')
}

export function plainToDoc(text: string): JSONContent {
  const lines = text.replace(/\r\n/g, '\n').split('\n')
  return {
    type: 'doc',
    content: lines.map((l) => (l ? { type: 'paragraph', content: [{ type: 'text', text: l }] } : { type: 'paragraph' }))
  }
}
