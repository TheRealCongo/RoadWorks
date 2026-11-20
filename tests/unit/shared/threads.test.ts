import { describe, it, expect } from 'vitest'
import { createBoard, type Author, type Board, type NodeRecord } from '../../../src/shared/model'
import {
  addReply,
  addThread,
  deleteComment,
  editComment,
  onNodesDeleted,
  parseMentions,
  reopenThread,
  resolveThread,
  threadPoint,
  threadsAt,
  type Mentionable
} from '../../../src/shared/threads'

const sam: Author = { id: 'u1', name: 'Sam', color: '#f2c14e', kind: 'person' }
const ana: Author = { id: 'u2', name: 'Ana', color: '#4ea3f2', kind: 'person' }
const claude: Mentionable = { id: 'claude', name: 'Claude', kind: 'agent' }
const planner: Mentionable = { id: 'planner', name: 'Planner', kind: 'agent' }
const twoWords: Mentionable = { id: 'tw', name: 'Two Words', kind: 'person' }

function board(): Board {
  const b = createBoard('T', null)
  b.nodes = [
    { id: 'n1', type: 'note', x: 10, y: 20, w: 100, h: 80, z: 0, data: {}, dataVersion: 1 },
    { id: 'f1', type: 'frame', x: 100, y: 100, w: 400, h: 300, z: -1000, data: {}, dataVersion: 1 },
    { id: 'n2', type: 'note', x: 5, y: 7, w: 80, h: 60, z: 1, parentId: 'f1', data: {}, dataVersion: 1 }
  ]
  return b
}

describe('addThread', () => {
  it('creates a thread with a first comment by the author', () => {
    const b = board()
    const t = addThread(b, { x: 3, y: 4 }, sam, 'Check this', [])
    expect(b.threads).toHaveLength(1)
    expect(t.id).toBeTruthy()
    expect(t.resolved).toBe(false)
    expect(t.createdAt).toBeTruthy()
    expect(t.comments).toHaveLength(1)
    expect(t.comments[0].author).toEqual(sam)
    expect(t.comments[0].text).toBe('Check this')
    expect(t.comments[0].createdAt).toBe(t.createdAt)
  })

  it('parses mentions in the first comment', () => {
    const b = board()
    const t = addThread(b, { x: 0, y: 0 }, sam, 'Hi @Planner', [planner])
    expect(t.comments[0].mentions).toEqual(['planner'])
  })

  it('copies the anchor so later edits do not alias', () => {
    const b = board()
    const anchor = { nodeId: 'n1', x: 1, y: 2 }
    addThread(b, anchor, sam, 'x', [])
    anchor.x = 99
    expect(b.threads[0].anchor).toEqual({ nodeId: 'n1', x: 1, y: 2 })
  })

  it('uses the provided time when given', () => {
    const b = board()
    const t = addThread(b, { x: 0, y: 0 }, sam, 'x', [], '2026-01-01T00:00:00.000Z')
    expect(t.createdAt).toBe('2026-01-01T00:00:00.000Z')
  })
})

describe('addReply', () => {
  it('appends a comment and returns it', () => {
    const b = board()
    addThread(b, { x: 0, y: 0 }, sam, 'hello', [])
    const c = addReply(b, b.threads[0].id, ana, 'done', [])
    expect(c).toBeTruthy()
    expect(b.threads[0].comments).toHaveLength(2)
    expect(c!.author).toEqual(ana)
  })

  it('returns null for an unknown thread', () => {
    const b = board()
    expect(addReply(b, 'missing', sam, 'x', [])).toBeNull()
  })
})

describe('editComment', () => {
  it('updates text, mentions and editedAt for the author', () => {
    const b = board()
    const t = addThread(b, { x: 0, y: 0 }, sam, 'first', [])
    const ok = editComment(b, t.id, t.comments[0].id, 'u1', 'first @Planner', [planner], '2026-02-02T00:00:00.000Z')
    expect(ok).toBe(true)
    expect(t.comments[0].text).toBe('first @Planner')
    expect(t.comments[0].mentions).toEqual(['planner'])
    expect(t.comments[0].editedAt).toBe('2026-02-02T00:00:00.000Z')
  })

  it('refuses a different author', () => {
    const b = board()
    const t = addThread(b, { x: 0, y: 0 }, sam, 'first', [])
    expect(editComment(b, t.id, t.comments[0].id, 'u2', 'hijack', [])).toBe(false)
    expect(t.comments[0].text).toBe('first')
  })

  it('refuses a deleted comment', () => {
    const b = board()
    const t = addThread(b, { x: 0, y: 0 }, sam, 'first', [])
    deleteComment(b, t.id, t.comments[0].id, 'u1')
    expect(editComment(b, t.id, t.comments[0].id, 'u1', 'nope', [])).toBe(false)
  })

  it('refuses an unknown thread or comment', () => {
    const b = board()
    const t = addThread(b, { x: 0, y: 0 }, sam, 'first', [])
    expect(editComment(b, 'gone', t.comments[0].id, 'u1', 'x', [])).toBe(false)
    expect(editComment(b, t.id, 'gone', 'u1', 'x', [])).toBe(false)
  })
})

describe('deleteComment', () => {
  it('soft deletes: marks deleted and clears text', () => {
    const b = board()
    const t = addThread(b, { x: 0, y: 0 }, sam, 'first', [planner])
    expect(deleteComment(b, t.id, t.comments[0].id, 'u1')).toBe(true)
    expect(t.comments[0].deleted).toBe(true)
    expect(t.comments[0].text).toBe('')
    expect(t.comments[0].mentions).toEqual([])
  })

  it('removes the thread when no live comments remain', () => {
    const b = board()
    const t = addThread(b, { x: 0, y: 0 }, sam, 'first', [])
    deleteComment(b, t.id, t.comments[0].id, 'u1')
    expect(b.threads).toHaveLength(0)
  })

  it('keeps the thread when other live comments remain', () => {
    const b = board()
    const t = addThread(b, { x: 0, y: 0 }, sam, 'first', [])
    addReply(b, t.id, ana, 'second', [])
    deleteComment(b, t.id, t.comments[0].id, 'u1')
    expect(b.threads).toHaveLength(1)
    expect(b.threads[0].comments).toHaveLength(2)
  })

  it('refuses a non-author', () => {
    const b = board()
    const t = addThread(b, { x: 0, y: 0 }, sam, 'first', [])
    expect(deleteComment(b, t.id, t.comments[0].id, 'u2')).toBe(false)
    expect(t.comments[0].deleted).toBeUndefined()
  })
})

describe('resolveThread / reopenThread', () => {
  it('resolves a thread and records who did it', () => {
    const b = board()
    const t = addThread(b, { x: 0, y: 0 }, sam, 'x', [])
    expect(resolveThread(b, t.id, ana)).toBe(true)
    expect(t.resolved).toBe(true)
    expect(t.resolvedBy).toEqual(ana)
  })

  it('reopens a thread and clears resolvedBy', () => {
    const b = board()
    const t = addThread(b, { x: 0, y: 0 }, sam, 'x', [])
    resolveThread(b, t.id, ana)
    expect(reopenThread(b, t.id)).toBe(true)
    expect(t.resolved).toBe(false)
    expect(t.resolvedBy).toBeUndefined()
  })

  it('returns false for an unknown thread', () => {
    const b = board()
    expect(resolveThread(b, 'gone', sam)).toBe(false)
    expect(reopenThread(b, 'gone')).toBe(false)
  })
})

describe('parseMentions', () => {
  it('matches a plain name', () => {
    expect(parseMentions('see @Planner soon', [planner])).toEqual(['planner'])
  })

  it('matches case-insensitively', () => {
    expect(parseMentions('@planner and @PLANNER', [planner])).toEqual(['planner'])
  })

  it('matches quoted names with spaces', () => {
    expect(parseMentions('ask @"Two Words"', [twoWords])).toEqual(['tw'])
  })

  it('ignores unknown names', () => {
    expect(parseMentions('hi @nobody', [planner])).toEqual([])
  })

  it('returns ids, not names', () => {
    expect(parseMentions('@Claude', [{ id: 'claude', name: 'Claude', kind: 'agent' }])).toEqual(['claude'])
  })

  it('deduplicates repeated mentions', () => {
    expect(parseMentions('@Planner again @Planner', [planner])).toEqual(['planner'])
  })

  it('keeps first-appearance order', () => {
    expect(parseMentions('@Ana then @Sam', [sam, ana])).toEqual(['u2', 'u1'])
  })

  it('stops a plain name at punctuation', () => {
    expect(parseMentions('@Planner, please', [planner])).toEqual(['planner'])
  })

  it('returns empty for no mentions', () => {
    expect(parseMentions('nothing here', [planner])).toEqual([])
  })

  it('handles empty text', () => {
    expect(parseMentions('', [planner])).toEqual([])
  })

  it('matches several names in one text', () => {
    expect(parseMentions('@Claude and @Planner', [claude, planner])).toEqual(['claude', 'planner'])
  })
})

describe('threadPoint', () => {
  it('returns the anchor for a board point', () => {
    const b = board()
    const t = addThread(b, { x: 33, y: 44 }, sam, 'x', [])
    expect(threadPoint(t, b.nodes)).toEqual({ x: 33, y: 44 })
  })

  it('follows a node anchor', () => {
    const b = board()
    const t = addThread(b, { nodeId: 'n1', x: 5, y: 6 }, sam, 'x', [])
    expect(threadPoint(t, b.nodes)).toEqual({ x: 15, y: 26 })
  })

  it('respects frame parents for a node anchor', () => {
    const b = board()
    const t = addThread(b, { nodeId: 'n2', x: 1, y: 2 }, sam, 'x', [])
    expect(threadPoint(t, b.nodes)).toEqual({ x: 106, y: 109 })
  })

  it('falls back to raw coordinates when the node is gone', () => {
    const b = board()
    const t = addThread(b, { nodeId: 'gone', x: 9, y: 9 }, sam, 'x', [])
    expect(threadPoint(t, b.nodes)).toEqual({ x: 9, y: 9 })
  })
})

describe('threadsAt', () => {
  it('filters open threads', () => {
    const b = board()
    const t1 = addThread(b, { x: 0, y: 0 }, sam, 'a', [])
    const t2 = addThread(b, { x: 0, y: 0 }, sam, 'b', [])
    resolveThread(b, t2.id, sam)
    expect(threadsAt(b, { open: true }).map((t) => t.id)).toEqual([t1.id])
  })

  it('filters resolved threads', () => {
    const b = board()
    addThread(b, { x: 0, y: 0 }, sam, 'a', [])
    const t2 = addThread(b, { x: 0, y: 0 }, sam, 'b', [])
    resolveThread(b, t2.id, sam)
    expect(threadsAt(b, { open: false }).map((t) => t.id)).toEqual([t2.id])
  })

  it('filters by mention', () => {
    const b = board()
    const t1 = addThread(b, { x: 0, y: 0 }, sam, '@planner', [planner])
    addThread(b, { x: 0, y: 0 }, sam, 'nothing', [])
    expect(threadsAt(b, { mentions: 'planner' }).map((t) => t.id)).toEqual([t1.id])
  })

  it('filters by first-comment author', () => {
    const b = board()
    const t1 = addThread(b, { x: 0, y: 0 }, sam, 'mine', [])
    const t2 = addThread(b, { x: 0, y: 0 }, ana, 'theirs', [])
    addReply(b, t2.id, sam, 'replied', [])
    expect(threadsAt(b, { authorId: 'u1' }).map((t) => t.id)).toEqual([t1.id])
  })
})

describe('onNodesDeleted', () => {
  it('turns a deleted node anchor into a board point', () => {
    const b = board()
    const t = addThread(b, { nodeId: 'n1', x: 5, y: 6 }, sam, 'x', [])
    onNodesDeleted(b, ['n1'])
    expect(t.anchor).toEqual({ x: 15, y: 26 })
  })

  it('uses the frame parent when converting a child anchor', () => {
    const b = board()
    const t = addThread(b, { nodeId: 'n2', x: 1, y: 2 }, sam, 'x', [])
    onNodesDeleted(b, ['n2'])
    expect(t.anchor).toEqual({ x: 106, y: 109 })
  })

  it('leaves anchors on surviving nodes alone', () => {
    const b = board()
    const t = addThread(b, { nodeId: 'n1', x: 5, y: 6 }, sam, 'x', [])
    onNodesDeleted(b, ['n2'])
    expect(t.anchor).toEqual({ nodeId: 'n1', x: 5, y: 6 })
  })

  it('leaves board anchors alone', () => {
    const b = board()
    const t = addThread(b, { x: 7, y: 8 }, sam, 'x', [])
    onNodesDeleted(b, ['n1'])
    expect(t.anchor).toEqual({ x: 7, y: 8 })
  })
})

describe('commentsMarkdown and pdf helpers', () => {
  it('lists threads with their node title and marks resolved ones', async () => {
    const { commentsMarkdown } = await import('../../../src/shared/threads')
    const { createBoard } = await import('../../../src/shared/model')
    const b = createBoard('B', null)
    const a = { id: 'u1', name: 'Sam', color: '#fff', kind: 'person' as const }
    b.threads = [
      { id: 't1', anchor: { nodeId: 'n1', x: 0, y: 0 }, resolved: false, createdAt: '2026-10-14T00:00:00Z', comments: [{ id: 'c1', author: a, text: 'Move the RP\nnorth', mentions: [], createdAt: '2026-10-14T01:00:00Z' }] },
      { id: 't2', anchor: { x: 5, y: 5 }, resolved: true, createdAt: '2026-10-14T00:00:00Z', comments: [{ id: 'c2', author: a, text: 'ok', mentions: [], createdAt: '2026-10-14T02:00:00Z' }] },
      { id: 't3', anchor: { x: 5, y: 5 }, resolved: false, createdAt: '2026-10-14T00:00:00Z', comments: [{ id: 'c3', author: a, text: '', mentions: [], createdAt: '2026-10-14T02:00:00Z', deleted: true }] }
    ]
    const md = commentsMarkdown(b, (id) => (id === 'n1' ? 'Phase 2' : undefined))
    expect(md).toContain('## Comments')
    expect(md).toContain('> **On "Phase 2"**')
    expect(md).toContain('> **Sam** (2026-10-14): Move the RP\n> north')
    expect(md).toContain('> **On the board** (resolved)')
    expect(md).not.toContain('t3')
    expect(commentsMarkdown({ ...b, threads: [] }, () => undefined)).toBe('')
  })
})
