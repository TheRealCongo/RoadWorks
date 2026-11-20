export interface PMNode {
  type: string
  attrs?: Record<string, any>
  content?: PMNode[]
  text?: string
  marks?: { type: string; attrs?: Record<string, any> }[]
}

function imageMarkdown(node: PMNode): string {
  const src = typeof node.attrs?.src === 'string' ? node.attrs.src : ''
  const alt = typeof node.attrs?.alt === 'string' ? node.attrs.alt : ''
  return `![${alt}](${src})`
}

function applyMarks(text: string, marks?: PMNode['marks']): string {
  let out = text
  for (const mark of marks ?? []) {
    switch (mark.type) {
      case 'bold':
        out = `**${out}**`
        break
      case 'italic':
        out = `*${out}*`
        break
      case 'strike':
        out = `~~${out}~~`
        break
      case 'code':
        out = '`' + out + '`'
        break
      case 'link': {
        const href = typeof mark.attrs?.href === 'string' ? mark.attrs.href : ''
        out = `[${out}](${href})`
        break
      }
      default:
        break
    }
  }
  return out
}

function inlineNode(node: PMNode): string {
  if (node.type === 'hardBreak') return '  \n'
  if (node.type === 'image') return imageMarkdown(node)
  if (node.text !== undefined) return applyMarks(node.text, node.marks)
  return inline(node.content ?? [])
}

function inline(nodes: PMNode[]): string {
  return nodes.map(inlineNode).join('')
}

/** Escape a line that would otherwise open a markdown block. */
function escapeLineStart(line: string): string {
  if (/^#{1,6}\s/.test(line)) return '\\' + line
  if (/^[-+>]\s/.test(line)) return '\\' + line
  if (/^\d+\.\s/.test(line)) return line.replace(/^(\d+)\./, '$1\\.')
  return line
}

function headingLevel(node: PMNode): number {
  const raw = node.attrs?.level
  if (typeof raw === 'number' && raw >= 1 && raw <= 6) return Math.floor(raw)
  return 1
}

function codeBlockLines(node: PMNode): string[] {
  const language = typeof node.attrs?.language === 'string' ? node.attrs.language : ''
  const code = (node.content ?? []).map((child) => child.text ?? '').join('')
  return ['```' + language, ...code.split('\n'), '```']
}

function listLines(node: PMNode, depth: number, ordered: boolean): string[] {
  const indent = '  '.repeat(depth)
  const lines: string[] = []
  let index = typeof node.attrs?.start === 'number' ? node.attrs.start : 1

  for (const item of node.content ?? []) {
    if (item.type !== 'listItem' && item.type !== 'taskItem') {
      for (const line of blockLines(item, depth)) lines.push(indent + line)
      continue
    }

    let marker: string
    if (item.type === 'taskItem') marker = item.attrs?.checked === true ? '- [x] ' : '- [ ] '
    else if (ordered) marker = `${index++}. `
    else marker = '- '

    let wrote = false
    for (const child of item.content ?? []) {
      if (child.type === 'paragraph' || child.type === 'heading') {
        const parts = inline(child.content ?? []).split('\n')
        parts.forEach((part, i) => {
          if (!wrote && i === 0) {
            lines.push(indent + marker + part)
            wrote = true
          } else {
            lines.push(indent + part)
          }
        })
      } else if (child.type === 'bulletList' || child.type === 'orderedList' || child.type === 'taskList') {
        lines.push(...listLines(child, depth + 1, child.type === 'orderedList'))
      } else {
        for (const line of blockLines(child, depth + 1)) lines.push(line === '' ? '' : indent + '  ' + line)
      }
    }
    if (!wrote) lines.push(indent + marker.trimEnd())
  }
  return lines
}

/** A column's GFM delimiter cell, from its first cell's alignment (TipTap's `align` attribute). */
const DELIMITER: Record<string, string> = { left: ':---', center: ':---:', right: '---:' }

function tableLines(node: PMNode): string[] {
  const rows: string[][] = []
  const aligns: string[] = []
  for (const row of node.content ?? []) {
    if (row.type !== 'tableRow') continue
    const cells: string[] = []
    for (const cell of row.content ?? []) {
      if (cell.type !== 'tableHeader' && cell.type !== 'tableCell') continue
      cells.push(inline(cell.content ?? []).replace(/\|/g, '\\|'))
      if (rows.length === 0) aligns.push(DELIMITER[cell.attrs?.align] ?? '---')
    }
    rows.push(cells)
  }
  if (rows.length === 0) return []
  const lines = [formatRow(rows[0]), formatRow(aligns)]
  for (let i = 1; i < rows.length; i++) lines.push(formatRow(rows[i]))
  return lines
}

function formatRow(cells: string[]): string {
  return '| ' + cells.join(' | ') + ' |'
}

function blockLines(node: PMNode, depth: number): string[] {
  switch (node.type) {
    case 'paragraph':
      return inline(node.content ?? []).split('\n').map(escapeLineStart)
    case 'heading':
      return [`${'#'.repeat(headingLevel(node))} ${inline(node.content ?? [])}`]
    case 'bulletList':
      return listLines(node, depth, false)
    case 'orderedList':
      return listLines(node, depth, true)
    case 'taskList':
      return listLines(node, depth, false)
    case 'codeBlock':
      return codeBlockLines(node)
    case 'blockquote':
      return renderBlocks(node.content ?? [], depth).map((line) => (line === '' ? '>' : `> ${line}`))
    case 'horizontalRule':
      return ['---']
    case 'image':
      return [imageMarkdown(node)]
    case 'table':
      return tableLines(node)
    default:
      if ((node.content ?? []).some((c) => c.type === 'text' || c.type === 'hardBreak' || c.type === 'image')) {
        return inline(node.content ?? []).split('\n').map(escapeLineStart)
      }
      if (node.content && node.content.length > 0) return renderBlocks(node.content, depth)
      if (typeof node.text === 'string') return [node.text]
      return []
  }
}

function renderBlocks(nodes: PMNode[], depth: number): string[] {
  const out: string[] = []
  for (const node of nodes) {
    if (out.length > 0) out.push('')
    out.push(...blockLines(node, depth))
  }
  return out
}

export function tiptapToMarkdown(doc: PMNode | null | undefined): string {
  if (!doc) return ''
  const blocks = doc.type === 'doc' ? doc.content ?? [] : [doc]
  const lines = renderBlocks(blocks, 0)
  while (lines.length > 0 && lines[lines.length - 1] === '') lines.pop()
  if (lines.length === 0) return ''
  return lines.join('\n') + '\n'
}

export function textToDoc(text: string): PMNode {
  return {
    type: 'doc',
    content: text.split('\n').map((line) =>
      line === ''
        ? { type: 'paragraph', content: [] }
        : { type: 'paragraph', content: [{ type: 'text', text: line }] }
    )
  }
}

function inlineText(nodes: PMNode[]): string {
  return nodes
    .map((node) => {
      if (node.type === 'text') return node.text ?? ''
      if (node.type === 'hardBreak') return '\n'
      if (node.type === 'image') return typeof node.attrs?.alt === 'string' ? node.attrs.alt : ''
      return inlineText(node.content ?? [])
    })
    .join('')
}

function blocksToText(nodes: PMNode[]): string[] {
  const out: string[] = []
  for (const node of nodes) {
    switch (node.type) {
      case 'paragraph':
      case 'heading':
        out.push(inlineText(node.content ?? []))
        break
      case 'bulletList':
      case 'orderedList':
        for (const item of node.content ?? []) {
          const content = item.content ?? []
          const first = content.find((c) => c.type === 'paragraph' || c.type === 'heading')
          out.push('- ' + inlineText(first?.content ?? []))
          for (const child of content) {
            if (child.type === 'bulletList' || child.type === 'orderedList' || child.type === 'taskList') {
              out.push(...blocksToText([child]))
            }
          }
        }
        break
      case 'taskList':
        for (const item of node.content ?? []) {
          const content = item.content ?? []
          const first = content.find((c) => c.type === 'paragraph' || c.type === 'heading')
          out.push((item.attrs?.checked === true ? '[x] ' : '[ ] ') + inlineText(first?.content ?? []))
          for (const child of content) {
            if (child.type === 'bulletList' || child.type === 'orderedList' || child.type === 'taskList') {
              out.push(...blocksToText([child]))
            }
          }
        }
        break
      case 'codeBlock':
        out.push(inlineText(node.content ?? []))
        break
      default:
        out.push(...blocksToText(node.content ?? []))
    }
  }
  return out
}

export function docToText(doc: PMNode | null | undefined): string {
  if (!doc) return ''
  return blocksToText(doc.type === 'doc' ? doc.content ?? [] : [doc]).join('\n')
}
