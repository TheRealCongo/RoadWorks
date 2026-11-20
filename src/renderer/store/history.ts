import type { Patch } from 'immer'

interface Entry {
  patches: Patch[]
  inverse: Patch[]
  mergeKey?: string
  /** Changes with the same group always merge into one step, however far apart (an agent run). */
  group?: string
  /** A sealed group keeps its id (for "undo run") but takes no more changes. */
  groupSealed?: boolean
  time: number
}

interface Stack {
  undo: Entry[]
  redo: Entry[]
}

/**
 * Per-board undo/redo of Immer patches. Records with the same mergeKey within 1 s merge;
 * records with the same group merge regardless of time.
 */
export class History {
  private stacks = new Map<string, Stack>()
  constructor(private limit = 200, private mergeWindowMs = 1000) {}

  private stack(boardId: string): Stack {
    let s = this.stacks.get(boardId)
    if (!s) {
      s = { undo: [], redo: [] }
      this.stacks.set(boardId, s)
    }
    return s
  }

  record(boardId: string, patches: Patch[], inverse: Patch[], mergeKey?: string, now = Date.now(), group?: string): void {
    if (patches.length === 0) return
    const s = this.stack(boardId)
    s.redo = []
    const last = s.undo[s.undo.length - 1]
    const sameGroup = !!group && !!last && last.group === group && !last.groupSealed
    const sameKey = !group && !!mergeKey && !!last && !last.group && last.mergeKey === mergeKey && now - last.time <= this.mergeWindowMs
    if (sameGroup || sameKey) {
      last.patches = [...last.patches, ...patches]
      last.inverse = [...inverse, ...last.inverse]
      last.time = now
      return
    }
    s.undo.push({ patches, inverse, mergeKey, group, time: now })
    if (s.undo.length > this.limit) s.undo.splice(0, s.undo.length - this.limit)
  }

  /** Returns patches to apply to undo, or null. */
  undo(boardId: string): Patch[] | null {
    const s = this.stack(boardId)
    const e = s.undo.pop()
    if (!e) return null
    s.redo.push(e)
    return e.inverse
  }

  redo(boardId: string): Patch[] | null {
    const s = this.stack(boardId)
    const e = s.redo.pop()
    if (!e) return null
    e.mergeKey = undefined
    e.group = undefined
    s.undo.push(e)
    return e.patches
  }

  /** The group of the step undo would revert next, if it has one. */
  topGroup(boardId: string): string | undefined {
    return this.stack(boardId).undo.at(-1)?.group
  }

  /** For tests and devtools: the undo stack's labels (group or merge key) and patch paths. */
  debug(boardId: string): { group?: string; mergeKey?: string; paths: string[] }[] {
    return this.stack(boardId).undo.map((e) => ({ group: e.group, mergeKey: e.mergeKey, paths: e.patches.slice(0, 4).map((p) => p.path.join('/')) }))
  }

  canUndo(boardId: string): boolean {
    return this.stack(boardId).undo.length > 0
  }

  canRedo(boardId: string): boolean {
    return this.stack(boardId).redo.length > 0
  }

  /** Stops merging into the last entry (e.g. on blur). Groups are sealed with sealGroup. */
  seal(boardId: string): void {
    const last = this.stack(boardId).undo.at(-1)
    if (last) last.mergeKey = undefined
  }

  /** Ends a group: later changes with the same group id start a new step. */
  sealGroup(boardId: string, group: string): void {
    const last = this.stack(boardId).undo.at(-1)
    if (last && last.group === group) last.groupSealed = true
  }

  clear(boardId: string): void {
    this.stacks.delete(boardId)
  }

  clearAll(): void {
    this.stacks.clear()
  }
}
