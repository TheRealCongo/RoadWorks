// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, cleanup, fireEvent, act } from '@testing-library/react'
import { createBoard } from '../../../src/shared/model'
import { useWorkspace } from '../../../src/renderer/store/workspace'
import { DrawingLayer } from '../../../src/renderer/canvas/DrawingLayer'

// The board's own pan and zoom are React Flow's job; here the canvas shows board points 1:1.
vi.mock('@xyflow/react', () => ({
  ViewportPortal: ({ children }: { children: unknown }) => children,
  useReactFlow: () => ({ screenToFlowPosition: (p: { x: number; y: number }) => p, getViewport: () => ({ x: 0, y: 0, zoom: 1 }) }),
  useViewport: () => ({ x: 0, y: 0, zoom: 1 })
}))

/** A pointer the browser cancels mid-stroke (a palm touch, a pen leaving range, a system gesture) ends the stroke without a keeper. */

beforeAll(() => {
  const el = HTMLElement.prototype as any
  el.setPointerCapture = el.setPointerCapture ?? (() => undefined)
  el.releasePointerCapture = el.releasePointerCapture ?? (() => undefined)
  if (typeof (window as any).PointerEvent === 'undefined') {
    class PointerEventShim extends MouseEvent {
      pointerId: number
      pointerType: string
      pressure: number
      constructor(type: string, init: PointerEventInit = {}) {
        super(type, init)
        this.pointerId = init.pointerId ?? 0
        this.pointerType = init.pointerType ?? 'mouse'
        this.pressure = init.pressure ?? 0
      }
    }
    ;(window as any).PointerEvent = PointerEventShim
  }
})

const BOARD = 'b1'
const strokes = (): { kind: string; points: number[][] }[] => useWorkspace.getState().boards[BOARD].strokes as any

beforeEach(() => {
  useWorkspace.setState({ boards: { [BOARD]: createBoard('Board', null, BOARD) }, currentBoardId: BOARD, tool: 'pen', selection: [], strokeSelection: [] })
})
afterEach(cleanup)

const ptr = (x: number, y: number, id = 1) => ({ pointerId: id, pointerType: 'mouse', isPrimary: true, button: 0, buttons: 1, clientX: x, clientY: y })

function mount(): HTMLElement {
  const r = render(<DrawingLayer boardId={BOARD} />)
  return r.container.querySelector('.pb-draw-capture') as HTMLElement
}
const draftPaths = (): number => document.querySelectorAll('.pb-strokes path').length

describe('pointercancel in the drawing layer', () => {
  it('drops a half-drawn pen stroke without keeping it, and the next stroke is whole', () => {
    const cap = mount()
    fireEvent.pointerDown(cap, ptr(10, 10))
    fireEvent.pointerMove(cap, ptr(50, 40))
    fireEvent.pointerMove(cap, ptr(90, 60))
    expect(draftPaths()).toBe(1)
    fireEvent.pointerCancel(cap, ptr(90, 60))
    // The half stroke is neither kept nor left on screen.
    expect(strokes()).toHaveLength(0)
    expect(draftPaths()).toBe(0)
    // A move from the cancelled pointer changes nothing.
    fireEvent.pointerMove(cap, ptr(120, 80))
    expect(draftPaths()).toBe(0)

    // The next stroke starts at its own press and has only its own points.
    fireEvent.pointerDown(cap, ptr(300, 300, 2))
    fireEvent.pointerMove(cap, ptr(340, 320, 2))
    fireEvent.pointerMove(cap, ptr(380, 340, 2))
    fireEvent.pointerUp(cap, ptr(380, 340, 2))
    const s = strokes()
    expect(s).toHaveLength(1)
    expect(s[0].kind).toBe('pen')
    expect(s[0].points[0].slice(0, 2)).toEqual([300, 300])
    expect(s[0].points.every((p) => p[0] >= 300 && p[1] >= 300)).toBe(true)
  })

  it('drops a half-drawn shape without keeping it', () => {
    useWorkspace.setState({ tool: 'rect' })
    const cap = mount()
    fireEvent.pointerDown(cap, ptr(10, 10))
    fireEvent.pointerMove(cap, ptr(200, 150))
    fireEvent.pointerCancel(cap, ptr(200, 150))
    expect(strokes()).toHaveLength(0)
    expect(draftPaths()).toBe(0)
    fireEvent.pointerDown(cap, ptr(400, 100, 2))
    fireEvent.pointerMove(cap, ptr(500, 180, 2))
    fireEvent.pointerUp(cap, ptr(500, 180, 2))
    expect(strokes()).toHaveLength(1)
    expect(strokes()[0].points[0].slice(0, 2)).toEqual([400, 100])
  })

  it('a cancelled lasso does not turn the next pen stroke into a lasso', () => {
    useWorkspace.setState({ tool: 'lasso' })
    const cap = mount()
    fireEvent.pointerDown(cap, ptr(10, 10))
    fireEvent.pointerMove(cap, ptr(100, 10))
    fireEvent.pointerMove(cap, ptr(100, 100))
    expect(document.querySelector('.pb-lasso')).not.toBeNull()
    fireEvent.pointerCancel(cap, ptr(100, 100))
    expect(document.querySelector('.pb-lasso')).toBeNull()
    expect(useWorkspace.getState().tool).toBe('lasso')

    act(() => useWorkspace.setState({ tool: 'pen' }))
    fireEvent.pointerDown(cap, ptr(300, 300, 2))
    fireEvent.pointerMove(cap, ptr(340, 320, 2))
    fireEvent.pointerUp(cap, ptr(340, 320, 2))
    expect(strokes()).toHaveLength(1)
    expect(strokes()[0].kind).toBe('pen')
    expect(document.querySelector('.pb-lasso')).toBeNull()
  })

  it('a cancelled eraser press does not make the next pen stroke erase', () => {
    useWorkspace.setState({ tool: 'eraser' })
    useWorkspace.getState().change(BOARD, (b) => {
      b.strokes.push({ id: 'old', kind: 'rect', points: [[0, 0, 0.5], [400, 400, 0.5]], color: '#fff', size: 4, opacity: 1 } as any)
    })
    const cap = mount()
    fireEvent.pointerDown(cap, ptr(900, 900))
    fireEvent.pointerCancel(cap, ptr(900, 900))

    act(() => useWorkspace.setState({ tool: 'pen' }))
    fireEvent.pointerDown(cap, ptr(0, 100, 2))
    fireEvent.pointerMove(cap, ptr(400, 100, 2))
    fireEvent.pointerUp(cap, ptr(400, 100, 2))
    // The rectangle's edge was crossed by a pen stroke, not an eraser: both are still there.
    expect(strokes().map((s) => s.kind).sort()).toEqual(['pen', 'rect'])
  })

  it('ignores a pointercancel from a pointer that is not the one drawing', () => {
    const cap = mount()
    fireEvent.pointerDown(cap, ptr(10, 10, 1))
    fireEvent.pointerMove(cap, ptr(60, 40, 1))
    fireEvent.pointerCancel(cap, ptr(60, 40, 7))
    fireEvent.pointerMove(cap, ptr(90, 60, 1))
    fireEvent.pointerUp(cap, ptr(90, 60, 1))
    expect(strokes()).toHaveLength(1)
    expect(strokes()[0].points.length).toBeGreaterThanOrEqual(3)
  })
})
