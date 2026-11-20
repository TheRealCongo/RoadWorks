// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest'
import { render, cleanup, act } from '@testing-library/react'
import type { JSONContent } from '@tiptap/react'
import { RichText, EMPTY_DOC } from '../../../src/renderer/ui/RichText'

// jsdom has no layout: give ProseMirror the few measuring calls it makes when the caret moves.
const noRect = { x: 0, y: 0, width: 0, height: 0, top: 0, left: 0, bottom: 0, right: 0, toJSON: () => ({}) }
Range.prototype.getBoundingClientRect = () => noRect as DOMRect
Range.prototype.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: function* () {} }) as unknown as DOMRectList
document.elementFromPoint = () => null

afterEach(cleanup)

const pm = (): HTMLElement => document.querySelector('.ProseMirror') as HTMLElement
const editorOf = (): { commands: { insertContent(c: string): boolean } } => (pm() as unknown as { editor: never }).editor
const text = (): string => pm().textContent ?? ''

describe('RichText and the text the page hands back', () => {
  it('keeps what was typed when the page hands back an older version of the text', () => {
    const emitted: JSONContent[] = []
    const props = (doc: JSONContent): JSX.Element => <RichText doc={doc} editable onChange={(d) => emitted.push(d)} />
    const view = render(props(EMPTY_DOC))
    act(() => void editorOf().commands.insertContent('a'))
    const afterA = emitted[emitted.length - 1]
    act(() => void editorOf().commands.insertContent('b'))
    const afterB = emitted[emitted.length - 1]
    expect(text()).toBe('ab')
    expect(afterB).not.toBe(afterA)
    // The page re-renders with the text as it was after the first key; the second key is already in the editor.
    view.rerender(props(afterA))
    expect(text()).toBe('ab')
    view.rerender(props(afterB))
    expect(text()).toBe('ab')
  })

  it('still shows a change that did not come from typing here (undo, restore, another window)', () => {
    const emitted: JSONContent[] = []
    const props = (doc: JSONContent): JSX.Element => <RichText doc={doc} editable onChange={(d) => emitted.push(d)} />
    const view = render(props(EMPTY_DOC))
    act(() => void editorOf().commands.insertContent('typed'))
    expect(text()).toBe('typed')
    view.rerender(props({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'restored' }] }] }))
    expect(text()).toBe('restored')
  })
})
