import { describe, it, expect } from 'vitest'
import { docToText, textToDoc, tiptapToMarkdown } from '../../../src/shared/markdown'
import type { PMNode } from '../../../src/shared/markdown'

function doc(...content: PMNode[]): PMNode {
  return { type: 'doc', content }
}

function text(value: string, marks?: PMNode['marks']): PMNode {
  const node: PMNode = { type: 'text', text: value }
  if (marks) node.marks = marks
  return node
}

function para(...content: PMNode[]): PMNode {
  return { type: 'paragraph', content }
}

function item(...content: PMNode[]): PMNode {
  return { type: 'listItem', content }
}

describe('tiptapToMarkdown', () => {
  it('renders paragraphs and headings separated by blank lines', () => {
    const input = doc(
      { type: 'heading', attrs: { level: 2 }, content: [text('Title')] },
      para(text('Hello world'))
    )
    expect(tiptapToMarkdown(input)).toBe('## Title\n\nHello world\n')
  })

  it('renders bullet lists with nested items indented by two spaces', () => {
    const input = doc(
      {
        type: 'bulletList',
        content: [
          item(para(text('one'))),
          item(
            para(text('two')),
            { type: 'bulletList', content: [item(para(text('nested')))] }
          )
        ]
      }
    )
    expect(tiptapToMarkdown(input)).toBe('- one\n- two\n  - nested\n')
  })

  it('numbers ordered lists from attrs.start', () => {
    const input = doc({
      type: 'orderedList',
      attrs: { start: 3 },
      content: [item(para(text('a'))), item(para(text('b')))]
    })
    expect(tiptapToMarkdown(input)).toBe('3. a\n4. b\n')
  })

  it('renders task items with checked state', () => {
    const input = doc({
      type: 'taskList',
      content: [
        { type: 'taskItem', attrs: { checked: true }, content: [para(text('done'))] },
        { type: 'taskItem', attrs: { checked: false }, content: [para(text('todo'))] }
      ]
    })
    expect(tiptapToMarkdown(input)).toBe('- [x] done\n- [ ] todo\n')
  })

  it('renders fenced code blocks with a language', () => {
    const withLang = doc({ type: 'codeBlock', attrs: { language: 'ts' }, content: [text('const a = 1')] })
    expect(tiptapToMarkdown(withLang)).toBe('```ts\nconst a = 1\n```\n')
    const plain = doc({ type: 'codeBlock', content: [text('x')] })
    expect(tiptapToMarkdown(plain)).toBe('```\nx\n```\n')
  })

  it('prefixes every blockquote line with >', () => {
    const input = doc({ type: 'blockquote', content: [para(text('first')), para(text('second'))] })
    expect(tiptapToMarkdown(input)).toBe('> first\n>\n> second\n')
  })

  it('renders horizontal rules and hard breaks', () => {
    expect(tiptapToMarkdown(doc({ type: 'horizontalRule' }))).toBe('---\n')
    const br = doc(para(text('a'), { type: 'hardBreak' }, text('b')))
    expect(tiptapToMarkdown(br)).toBe('a  \nb\n')
  })

  it('renders images', () => {
    const input = doc({ type: 'image', attrs: { src: 'pic.png', alt: 'A picture' } })
    expect(tiptapToMarkdown(input)).toBe('![A picture](pic.png)\n')
  })

  it('renders GFM tables and escapes pipes in cells', () => {
    const input = doc({
      type: 'table',
      content: [
        {
          type: 'tableRow',
          content: [
            { type: 'tableHeader', content: [para(text('A'))] },
            { type: 'tableHeader', content: [para(text('B'))] }
          ]
        },
        {
          type: 'tableRow',
          content: [
            { type: 'tableCell', content: [para(text('1'))] },
            { type: 'tableCell', content: [para(text('2|3'))] }
          ]
        }
      ]
    })
    expect(tiptapToMarkdown(input)).toBe('| A | B |\n| --- | --- |\n| 1 | 2\\|3 |\n')
  })

  it('renders text marks and links', () => {
    const combo = doc(
      para(
        text('x', [
          { type: 'bold' },
          { type: 'italic' },
          { type: 'strike' },
          { type: 'code' },
          { type: 'link', attrs: { href: 'https://e.com' } }
        ])
      )
    )
    expect(tiptapToMarkdown(combo)).toBe('[`~~***x***~~`](https://e.com)\n')

    const link = doc(para(text('site', [{ type: 'link', attrs: { href: 'https://a.b' } }])))
    expect(tiptapToMarkdown(link)).toBe('[site](https://a.b)\n')
  })

  it('escapes markdown block starts at the beginning of a line', () => {
    const input = doc(
      para(
        text('# not a heading'),
        { type: 'hardBreak' },
        text('- not a list'),
        { type: 'hardBreak' },
        text('+ not a list'),
        { type: 'hardBreak' },
        text('> not a quote'),
        { type: 'hardBreak' },
        text('1. not a list')
      )
    )
    const expected = ['\\# not a heading  ', '\\- not a list  ', '\\+ not a list  ', '\\> not a quote  ', '1\\. not a list'].join('\n') + '\n'
    expect(tiptapToMarkdown(input)).toBe(expected)
  })

  it('renders the children of unknown block and inline nodes', () => {
    const block = doc({ type: 'customBlock', content: [para(text('inner'))] })
    expect(tiptapToMarkdown(block)).toBe('inner\n')

    const inline = doc(para({ type: 'mention', attrs: { id: 'u' }, content: [text('@bob')] }))
    expect(tiptapToMarkdown(inline)).toBe('@bob\n')
  })

  it('handles empty input', () => {
    expect(tiptapToMarkdown(null)).toBe('')
    expect(tiptapToMarkdown(undefined)).toBe('')
    expect(tiptapToMarkdown({ type: 'doc', content: [] })).toBe('')
  })
})

describe('textToDoc / docToText', () => {
  it('round-trips plain text with empty lines', () => {
    const text = 'first line\n\nthird line'
    const parsed = textToDoc(text)
    expect(parsed.type).toBe('doc')
    expect(parsed.content).toHaveLength(3)
    expect(parsed.content![1]).toEqual({ type: 'paragraph', content: [] })
    expect(docToText(parsed)).toBe(text)
  })

  it('turns an empty string into a single empty paragraph', () => {
    const parsed = textToDoc('')
    expect(parsed.content).toHaveLength(1)
    expect(docToText(parsed)).toBe('')
  })

  it('prefixes list and task items in plain text', () => {
    const input = doc(
      { type: 'bulletList', content: [item(para(text('a')))] },
      {
        type: 'taskList',
        content: [
          { type: 'taskItem', attrs: { checked: true }, content: [para(text('b'))] },
          { type: 'taskItem', attrs: { checked: false }, content: [para(text('c'))] }
        ]
      }
    )
    expect(docToText(input)).toBe('- a\n[x] b\n[ ] c')
    expect(docToText(null)).toBe('')
  })
})
