import { describe, it, expect } from 'vitest'
import { markdownToDoc } from '../../../src/shared/agent/markdownDoc'
import { tiptapToMarkdown, type PMNode } from '../../../src/shared/markdown'

describe('markdownToDoc', () => {
  it('converts headings, paragraphs and marks', () => {
    const d = markdownToDoc('# Plan\n\nMove to **RP Alpha** at *0600*, see [map](https://example.com) and `grid 123`.')
    expect(d.content![0]).toMatchObject({ type: 'heading', attrs: { level: 1 } })
    const p = d.content![1]
    expect(p.type).toBe('paragraph')
    const bold = p.content!.find((n) => n.marks?.some((m) => m.type === 'bold'))
    expect(bold?.text).toBe('RP Alpha')
    expect(p.content!.find((n) => n.marks?.some((m) => m.type === 'link'))?.marks?.[0].attrs?.href).toBe('https://example.com')
    expect(p.content!.find((n) => n.marks?.some((m) => m.type === 'code'))?.text).toBe('grid 123')
  })

  it('builds nested bullet, numbered and task lists', () => {
    const d = markdownToDoc('- one\n  - one a\n- two\n\n1. first\n2. second\n\n- [ ] todo\n- [x] done')
    expect(d.content!.map((n) => n.type)).toEqual(['bulletList', 'orderedList', 'taskList'])
    expect(d.content![0].content![0].content![1].type).toBe('bulletList')
    expect(d.content![2].content![1].attrs).toEqual({ checked: true })
  })

  it('keeps code blocks, quotes and rules', () => {
    const d = markdownToDoc('```c\nint x;\n```\n> quoted\n\n---')
    expect(d.content!.map((n) => n.type)).toEqual(['codeBlock', 'blockquote', 'horizontalRule'])
    expect(d.content![0].attrs).toEqual({ language: 'c' })
  })

  it('never makes empty text nodes and gives an empty doc a paragraph', () => {
    expect(markdownToDoc('')).toEqual({ type: 'doc', content: [{ type: 'paragraph' }] })
    const json = JSON.stringify(markdownToDoc('**bold**'))
    expect(json).not.toContain('"text":""')
  })

  it('round-trips through the Markdown exporter', () => {
    const md = '# Title\n\n- a\n- b\n\nText with **bold**.'
    const back = tiptapToMarkdown(markdownToDoc(md) as any).trim()
    expect(back).toContain('# Title')
    expect(back).toContain('- a')
    expect(back).toContain('**bold**')
  })

  it('keeps underscores inside words as text (CommonMark), while * still works inside words', () => {
    const first = (md: string): PMNode[] => markdownToDoc(md).content![0].content!
    const marked = (md: string): [string, string][] => first(md).map((n) => [n.text!, (n.marks ?? []).map((m) => m.type).join()])
    expect(first('Mesh LightCeiling_02_lamp and snake_case_name, also foo__bar__.')).toEqual([{ type: 'text', text: 'Mesh LightCeiling_02_lamp and snake_case_name, also foo__bar__.' }])
    expect(marked('Отчёт_2_итог')).toEqual([['Отчёт_2_итог', '']])
    expect(marked('an _italic_ word')).toEqual([['an ', ''], ['italic', 'italic'], [' word', '']])
    expect(marked('_foo_bar_')).toEqual([['foo_bar', 'italic']])
    expect(marked('(_Отчёт_)')).toEqual([['(', ''], ['Отчёт', 'italic'], [')', '']])
    expect(marked('a __bold__ word')).toEqual([['a ', ''], ['bold', 'bold'], [' word', '']])
    expect(marked('un*frigging*believable and x**y**z')).toEqual([['un', ''], ['frigging', 'italic'], ['believable and x', ''], ['y', 'bold'], ['z', '']])
  })

  it("converts GFM pipe tables into the note editor's table nodes", () => {
    const d = markdownToDoc('Intro\n| Part | Status | Note |\n|:---|:-:|---:|\n| **Grid** | `a\\|b` | [map](https://example.com) |\n| lamp_02_x |\n\nAfter')
    expect(d.content!.map((n) => n.type)).toEqual(['paragraph', 'table', 'paragraph'])
    const cell = (type: string, align: string | null, content: PMNode[]): PMNode => ({
      type,
      attrs: { colspan: 1, rowspan: 1, colwidth: null, align },
      content: [content.length ? { type: 'paragraph', content } : { type: 'paragraph' }]
    })
    const t = (text: string, marks?: PMNode['marks']): PMNode => (marks ? { type: 'text', text, marks } : { type: 'text', text })
    expect(d.content![1]).toEqual({
      type: 'table',
      content: [
        { type: 'tableRow', content: [cell('tableHeader', 'left', [t('Part')]), cell('tableHeader', 'center', [t('Status')]), cell('tableHeader', 'right', [t('Note')])] },
        {
          type: 'tableRow',
          content: [
            cell('tableCell', 'left', [t('Grid', [{ type: 'bold' }])]),
            cell('tableCell', 'center', [t('a|b', [{ type: 'code' }])]),
            cell('tableCell', 'right', [t('map', [{ type: 'link', attrs: { href: 'https://example.com' } }])])
          ]
        },
        // A short row gets empty cells.
        { type: 'tableRow', content: [cell('tableCell', 'left', [t('lamp_02_x')]), cell('tableCell', 'center', []), cell('tableCell', 'right', [])] }
      ]
    })
    expect(JSON.stringify(d)).not.toContain('"text":""')
  })

  it('leaves pipes without a matching delimiter row as text', () => {
    expect(markdownToDoc('a | b\nc | d').content!.map((n) => n.type)).toEqual(['paragraph'])
    expect(markdownToDoc('| a | b |\n| --- |').content!.map((n) => n.type)).toEqual(['paragraph'])
  })

  it('round-trips a table through the Markdown exporter', () => {
    const md = '| Part | Status |\n| :--- | ---: |\n| **Grid** | a\\|b |\n| Lamp | done |'
    expect(tiptapToMarkdown(markdownToDoc(md) as any).trim()).toBe(md)
  })
})
