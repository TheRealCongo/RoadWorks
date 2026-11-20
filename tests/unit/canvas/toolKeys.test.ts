import { beforeEach, describe, expect, it } from 'vitest'
import { useWorkspace } from '../../../src/renderer/store/workspace'
import { handleCanvasKey } from '../../../src/renderer/canvas/shortcuts'

/** A key press with nothing focused (so the tool letters are live). */
function press(key: string, mods: { shift?: boolean; alt?: boolean; ctrl?: boolean } = {}): boolean {
  const e = { key, shiftKey: !!mods.shift, altKey: !!mods.alt, ctrlKey: !!mods.ctrl, metaKey: false, target: null, preventDefault() {} }
  return handleCanvasKey(e as unknown as KeyboardEvent, [])
}
const tool = (): string => useWorkspace.getState().tool

describe('tool keys on the canvas', () => {
  beforeEach(() => useWorkspace.getState().setTool('select'))

  it('Shift+L arms the Line tool, from any other tool', () => {
    for (const from of ['pen', 'highlighter', 'eraser', 'rect', 'lasso'] as const) {
      useWorkspace.getState().setTool(from)
      expect(press('L', { shift: true })).toBe(true)
      expect(tool()).toBe('line')
    }
  })

  it('plain L is still the lasso, and a typed capital without Shift (Caps Lock) is too', () => {
    expect(press('l')).toBe(true)
    expect(tool()).toBe('lasso')
    useWorkspace.getState().setTool('select')
    expect(press('L')).toBe(true)
    expect(tool()).toBe('lasso')
  })

  it('Ctrl+L stays lock/unlock and does not change the tool', () => {
    useWorkspace.getState().setTool('pen')
    press('l', { ctrl: true })
    expect(tool()).toBe('pen')
  })

  it('the other tool keys act as before', () => {
    const expected: [string, { shift?: boolean }, string][] = [
      ['v', {}, 'select'],
      ['p', {}, 'pen'],
      ['P', { shift: true }, 'pen'],
      ['h', {}, 'highlighter'],
      ['e', {}, 'eraser'],
      ['c', {}, 'comment'],
      ['T', { shift: true }, 'text']
    ]
    for (const [key, mods, want] of expected) {
      useWorkspace.getState().setTool('line')
      expect(press(key, mods)).toBe(true)
      expect(tool()).toBe(want)
    }
  })
})
