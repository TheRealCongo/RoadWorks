// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { render, cleanup, fireEvent, act } from '@testing-library/react'
import { StyleBar } from '../../../src/renderer/features/draw/StyleBar'
import { ToolRail } from '../../../src/renderer/ui/ToolRail'
import { ShortcutsSheet, useShortcuts } from '../../../src/renderer/features/help/Shortcuts'
import { useWorkspace, type Tool } from '../../../src/renderer/store/workspace'

afterEach(() => {
  cleanup()
  useShortcuts.setState({ open: false })
})
beforeEach(() => useWorkspace.setState({ tool: 'select', strokeSelection: [] }))

/** What the style bar must call each tool it appears for. */
const NAMES: [Tool, string][] = [
  ['pen', 'Pen'],
  ['highlighter', 'Highlighter'],
  ['line', 'Line'],
  ['arrow', 'Arrow'],
  ['rect', 'Rectangle'],
  ['ellipse', 'Ellipse'],
  ['diamond', 'Diamond'],
  ['triangle', 'Triangle'],
  ['star', 'Star'],
  ['hexagon', 'Hexagon'],
  ['polygon', 'Polygon'],
  ['callout', 'Callout'],
  ['text', 'Text'],
  ['eraser', 'Eraser'],
  ['stamp', 'Stamp']
]

/** The rail button that carries each tool (the shapes sit in the flyout). */
const RAIL_LABEL: Partial<Record<Tool, string>> = {
  pen: 'Pen',
  highlighter: 'Highlighter',
  text: 'Text',
  eraser: 'Eraser',
  line: 'Line',
  arrow: 'Arrow',
  rect: 'Rectangle',
  ellipse: 'Ellipse',
  diamond: 'Diamond',
  triangle: 'Triangle',
  star: 'Star',
  hexagon: 'Hexagon',
  polygon: 'Polygon',
  callout: 'Callout'
}

const icon = (el: Element | null | undefined): string => el?.querySelector('svg')?.innerHTML ?? ''
const railButton = (root: ParentNode, label: string): HTMLButtonElement => root.querySelector(`.pb-rail button[aria-label^="${label}"]`) as HTMLButtonElement
const shapesButton = (root: ParentNode): HTMLButtonElement => root.querySelector('.pb-rail button[aria-label="Shapes"]') as HTMLButtonElement

describe('the style bar names the armed tool', () => {
  for (const [tool, name] of NAMES) {
    it(`${tool}: starts with "${name}" and its icon`, () => {
      useWorkspace.setState({ tool })
      const { container } = render(<StyleBar />)
      const bar = container.querySelector('.pb-stylebar') as HTMLElement
      expect(bar).toBeTruthy()
      const label = bar.firstElementChild as HTMLElement
      expect(label.className).toContain('pb-stylebar-tool')
      expect(label.textContent).toBe(name)
      expect(icon(label)).not.toBe('')
    })
  }

  it('uses the icon the rail (or the shapes flyout) shows for the same tool', () => {
    const rail = render(<ToolRail />)
    fireEvent.click(shapesButton(rail.container)) // open the flyout
    const railIcons: Partial<Record<Tool, string>> = {}
    for (const [tool, label] of Object.entries(RAIL_LABEL) as [Tool, string][]) {
      const b = railButton(rail.container, label)
      expect(b, `rail button for ${tool}`).toBeTruthy()
      railIcons[tool] = icon(b)
    }
    rail.unmount()
    for (const [tool] of NAMES) {
      const want = railIcons[tool]
      if (!want) continue // the stamp has no rail button
      useWorkspace.setState({ tool })
      const { container, unmount } = render(<StyleBar />)
      expect(icon(container.querySelector('.pb-stylebar-tool')), tool).toBe(want)
      unmount()
    }
  })

  it('shows no tool name for tools without a style bar, or while strokes are selected', () => {
    for (const tool of ['select', 'lasso', 'comment'] as Tool[]) {
      useWorkspace.setState({ tool })
      const { container, unmount } = render(<StyleBar />)
      expect(container.querySelector('.pb-stylebar'), tool).toBeNull()
      unmount()
    }
    // With strokes selected the bar edits those strokes, not the armed tool.
    useWorkspace.setState({ tool: 'pen', strokeSelection: ['s1'] })
    const { container } = render(<StyleBar />)
    expect(container.querySelector('.pb-stylebar')).toBeTruthy()
    expect(container.querySelector('.pb-stylebar-tool')).toBeNull()
  })

  it('changes name when the tool changes', () => {
    useWorkspace.setState({ tool: 'line' })
    const { container } = render(<StyleBar />)
    const name = (): string => container.querySelector('.pb-stylebar-tool')?.textContent ?? ''
    expect(name()).toBe('Line')
    act(() => useWorkspace.getState().setTool('pen'))
    expect(name()).toBe('Pen')
    act(() => useWorkspace.getState().setTool('line'))
    expect(name()).toBe('Line')
  })
})

describe('the Shapes rail button shows the armed shape', () => {
  it('has the generic icon until a shape is armed, then the shape\'s own icon from the flyout', () => {
    const generic = icon(shapesButton(render(<ToolRail />).container))
    cleanup()
    for (const [tool, label] of Object.entries(RAIL_LABEL) as [Tool, string][]) {
      if (['pen', 'highlighter', 'text', 'eraser'].includes(tool)) continue
      useWorkspace.setState({ tool })
      const { container, unmount } = render(<ToolRail />)
      const shown = icon(shapesButton(container))
      expect(shown, `${tool} on the Shapes button`).not.toBe(generic)
      fireEvent.click(shapesButton(container))
      expect(shown, `${tool} like the flyout`).toBe(icon(railButton(container, label)))
      unmount()
    }
    // Pen, Highlighter, Eraser and Select are not shapes: the Shapes button stays generic.
    for (const tool of ['select', 'pen', 'highlighter', 'eraser', 'lasso'] as Tool[]) {
      useWorkspace.setState({ tool })
      const { container, unmount } = render(<ToolRail />)
      expect(icon(shapesButton(container)), tool).toBe(generic)
      unmount()
    }
  })

  it('names the Line key in the flyout', () => {
    const { container } = render(<ToolRail />)
    fireEvent.click(shapesButton(container))
    expect(railButton(container, 'Line').getAttribute('aria-label')).toBe('Line (Shift+L)')
    expect(railButton(container, 'Line').getAttribute('title')).toBe('Line (Shift+L)')
    // The lasso keeps plain L.
    expect(railButton(container, 'Lasso').getAttribute('aria-label')).toBe('Lasso select (L)')
  })
})

describe('the Shortcuts sheet', () => {
  function rows(): Map<string, string> {
    useShortcuts.setState({ open: true })
    const { container } = render(<ShortcutsSheet />)
    const out = new Map<string, string>()
    for (const row of Array.from(container.querySelectorAll('dl > div'))) out.set(row.querySelector('dt')?.textContent ?? '', row.querySelector('dd')?.textContent ?? '')
    return out
  }

  it('lists every tool key', () => {
    const r = rows()
    expect(r.get('V')).toMatch(/select/i)
    expect(r.get('P')).toMatch(/pen/i)
    expect(r.get('H')).toMatch(/highlighter/i)
    expect(r.get('E')).toMatch(/eraser/i)
    expect(r.get('L')).toMatch(/lasso/i)
    expect(r.get('Shift L')).toMatch(/^line/i)
    expect(r.get('C')).toMatch(/comment/i)
    expect(r.get('Shift T')).toMatch(/text/i)
    expect(r.get('G')).toMatch(/grid/i)
  })

  it('says Shift snaps lines to 15 degrees', () => {
    const r = rows()
    const key = [...r.keys()].find((k) => /shift/i.test(k) && /line/i.test(k))
    expect(key, 'a Shift + line entry').toBeTruthy()
    expect(r.get(key!)).toMatch(/15/)
  })
})
