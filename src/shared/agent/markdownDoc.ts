import type { PMNode } from '../markdown'

/**
 * Markdown -> TipTap/ProseMirror JSON for notes written by agents. Covers what agents write:
 * headings, paragraphs, bullet/numbered/task lists (nested by indent), quotes, fenced code,
 * GFM pipe tables, horizontal rules, bold, italic, strike, inline code and links. Unknown syntax stays as text.
 */
export function markdownToDoc(md: string): PMNode {
  const lines = md.replace(/\r\n?/g, '\n').split('\n')
  const content: PMNode[] = []
  let i = 0
  const para: string[] = []
  const flush = (): void => {
    if (para.length) content.push({ type: 'paragraph', content: inline(para.join(' ')) })
    para.length = 0
  }
  while (i < lines.length) {
    const line = lines[i]
    const fence = /^\s*(```|~~~)\s*([\w+-]*)\s*$/.exec(line)
    if (fence) {
      flush()
      const code: string[] = []
      i++
      while (i < lines.length && !lines[i].trim().startsWith(fence[1])) code.push(lines[i++])
      i++
      const node: PMNode = { type: 'codeBlock', content: code.length ? [{ type: 'text', text: code.join('\n') }] : [] }
      if (fence[2]) node.attrs = { language: fence[2] }
      content.push(node)
      continue
    }
    const h = /^(#{1,6})\s+(.*)$/.exec(line)
    if (h) {
      flush()
      content.push({ type: 'heading', attrs: { level: Math.min(3, h[1].length) }, content: inline(h[2].trim()) })
      i++
      continue
    }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) {
      flush()
      content.push({ type: 'horizontalRule' })
      i++
      continue
    }
    if (/^\s*>/.test(line)) {
      flush()
      const q: string[] = []
      while (i < lines.length && /^\s*>/.test(lines[i])) q.push(lines[i++].replace(/^\s*>\s?/, ''))
      content.push({ type: 'blockquote', content: (markdownToDoc(q.join('\n')).content ?? []) as PMNode[] })
      continue
    }
    if (LIST.test(line)) {
      flush()
      const block: string[] = []
      while (i < lines.length && (LIST.test(lines[i]) || (/^\s{2,}\S/.test(lines[i]) && block.length))) block.push(lines[i++])
      content.push(...parseList(block))
      continue
    }
    const aligns = i + 1 < lines.length && line.includes('|') ? tableAligns(lines[i + 1], cells(line).length) : null
    if (aligns) {
      flush()
      const rows = [cells(line)]
      i += 2
      while (i < lines.length && lines[i].trim() && lines[i].includes('|')) rows.push(cells(lines[i++]))
      content.push(table(rows, aligns))
      continue
    }
    if (!line.trim()) {
      flush()
      i++
      continue
    }
    para.push(line.trim())
    i++
  }
  flush()
  return { type: 'doc', content: content.length ? content : [{ type: 'paragraph' }] }
}

const LIST = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/

/** A pipe-table row's cells: the outer pipes dropped, split at pipes that aren't escaped (\|), trimmed. */
function cells(row: string): string[] {
  return row
    .trim()
    .replace(/^\|/, '')
    .replace(/(?<!\\)\|$/, '')
    .split(/(?<!\\)\|/)
    .map((c) => c.trim().replace(/\\\|/g, '|'))
}

/** The column alignments of a GFM delimiter row (| :--- | :-: | ---: |), or null when `row` isn't one for `n` columns. */
function tableAligns(row: string, n: number): (string | null)[] | null {
  if (!row.includes('|')) return null
  const c = cells(row)
  if (c.length !== n || !c.every((x) => /^:?-+:?$/.test(x))) return null
  return c.map((x) => (x.startsWith(':') ? (x.endsWith(':') ? 'center' : 'left') : x.endsWith(':') ? 'right' : null))
}

/** A GFM table as the note editor's table nodes (TipTap's TableKit): header cells in the first row, then cells. */
function table(rows: string[][], aligns: (string | null)[]): PMNode {
  return {
    type: 'table',
    content: rows.map((row, r) => ({
      type: 'tableRow',
      // Every row has the header's columns: missing cells are empty, extra ones are dropped (as GFM does).
      content: aligns.map((align, c) => {
        const text = inline(row[c] ?? '')
        return {
          type: r === 0 ? 'tableHeader' : 'tableCell',
          attrs: { colspan: 1, rowspan: 1, colwidth: null, align },
          content: [text.length ? { type: 'paragraph', content: text } : { type: 'paragraph' }]
        }
      })
    }))
  }
}

interface Item {
  indent: number
  ordered: boolean
  task: boolean
  checked: boolean
  text: string
  children: Item[]
}

function parseList(block: string[]): PMNode[] {
  const root: Item[] = []
  const stack: Item[] = []
  for (const raw of block) {
    const m = LIST.exec(raw)
    if (!m) {
      // A continuation line belongs to the last item.
      const last = stack[stack.length - 1]
      if (last) last.text += ' ' + raw.trim()
      continue
    }
    const indent = m[1].replace(/\t/g, '  ').length
    const task = /^\[( |x|X)\]\s+/.exec(m[3])
    const item: Item = { indent, ordered: /\d/.test(m[2]), task: !!task, checked: !!task && task[1] !== ' ', text: task ? m[3].slice(task[0].length) : m[3], children: [] }
    while (stack.length && stack[stack.length - 1].indent >= indent) stack.pop()
    if (stack.length) stack[stack.length - 1].children.push(item)
    else root.push(item)
    stack.push(item)
  }
  return group(root)
}

/** Consecutive items of the same kind become one list node. */
function group(items: Item[]): PMNode[] {
  const out: PMNode[] = []
  let cur: PMNode | null = null
  let kind = ''
  for (const it of items) {
    const k = it.task ? 'taskList' : it.ordered ? 'orderedList' : 'bulletList'
    if (!cur || k !== kind) {
      cur = { type: k, content: [] }
      kind = k
      out.push(cur)
    }
    const body: PMNode[] = [{ type: 'paragraph', content: inline(it.text) }, ...group(it.children)]
    cur.content!.push(it.task ? { type: 'taskItem', attrs: { checked: it.checked }, content: body } : { type: 'listItem', content: body })
  }
  return out
}

// Bold (1 or 2), italic (3 or 4), strike, code, link. As in CommonMark, `_` and `__` don't open or close inside a
// word (LightCeiling_02_lamp stays as written); `*` and `**` do.
const INLINE = /\*\*(.+?)\*\*|(?<![\p{L}\p{N}_])__(.+?)__(?![\p{L}\p{N}_])|\*(?!\s)(.+?)(?<!\s)\*|(?<![\p{L}\p{N}_])_(?!\s)(.+?)(?<!\s)_(?![\p{L}\p{N}_])|~~(.+?)~~|`([^`]+)`|\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/u

/** Inline marks. Text nodes are never empty (ProseMirror rejects those). */
export function inline(text: string, marks: PMNode['marks'] = []): PMNode[] {
  const out: PMNode[] = []
  let rest = text
  while (rest) {
    const m = INLINE.exec(rest)
    if (!m) {
      out.push(textNode(rest, marks))
      break
    }
    if (m.index > 0) out.push(textNode(rest.slice(0, m.index), marks))
    if ((m[1] ?? m[2]) !== undefined) out.push(...inline(m[1] ?? m[2], [...(marks ?? []), { type: 'bold' }]))
    else if ((m[3] ?? m[4]) !== undefined) out.push(...inline(m[3] ?? m[4], [...(marks ?? []), { type: 'italic' }]))
    else if (m[5] !== undefined) out.push(...inline(m[5], [...(marks ?? []), { type: 'strike' }]))
    else if (m[6] !== undefined) out.push(textNode(m[6], [...(marks ?? []), { type: 'code' }]))
    else if (m[7] !== undefined) out.push(...inline(m[7], [...(marks ?? []), { type: 'link', attrs: { href: m[8] } }]))
    rest = rest.slice(m.index + m[0].length)
  }
  return out.filter((n) => n.text !== '')
}

function textNode(text: string, marks: PMNode['marks']): PMNode {
  const n: PMNode = { type: 'text', text }
  if (marks && marks.length) n.marks = marks
  return n
}
