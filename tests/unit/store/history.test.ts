import { describe, it, expect } from 'vitest'
import { produceWithPatches, applyPatches, enablePatches } from 'immer'
import { History } from '../../../src/renderer/store/history'

enablePatches()

describe('History', () => {
  it('merges records with the same key inside the window and undoes them as one', () => {
    const h = new History()
    let s = { text: '' }
    const edit = (t: string, now: number) => {
      const [next, p, inv] = produceWithPatches(s, (d) => { d.text = t })
      s = next
      h.record('b', p, inv, 'text:n1', now)
    }
    edit('a', 0)
    edit('ab', 500)
    edit('abc', 900)
    s = applyPatches(s, h.undo('b')!)
    expect(s.text).toBe('')
    expect(h.canUndo('b')).toBe(false)
    s = applyPatches(s, h.redo('b')!)
    expect(s.text).toBe('abc')
  })
  it('does not merge after the window', () => {
    const h = new History()
    let s = { n: 0 }
    for (const [v, t] of [[1, 0], [2, 1500]] as const) {
      const [next, p, inv] = produceWithPatches(s, (d) => { d.n = v })
      s = next
      h.record('b', p, inv, 'k', t)
    }
    s = applyPatches(s, h.undo('b')!)
    expect(s.n).toBe(1)
  })
  it('drops the oldest beyond the limit', () => {
    const h = new History(3)
    let s = { n: 0 }
    for (let i = 1; i <= 5; i++) {
      const [next, p, inv] = produceWithPatches(s, (d) => { d.n = i })
      s = next
      h.record('b', p, inv)
    }
    let undos = 0
    while (h.undo('b')) undos++
    expect(undos).toBe(3)
  })
  it('a new record clears redo', () => {
    const h = new History()
    let s = { n: 0 }
    const set = (v: number) => {
      const [next, p, inv] = produceWithPatches(s, (d) => { d.n = v })
      s = next
      h.record('b', p, inv)
    }
    set(1)
    h.undo('b')
    set(2)
    expect(h.canRedo('b')).toBe(false)
  })
})
