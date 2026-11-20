import { newId } from './ids'
import { nowIso, type Author, type Board, type Comment, type NodeRecord, type Thread } from './model'

/**
 * Pure thread operations. All functions work on an Immer draft or a plain Board, so they
 * can be shared between the renderer, the hub and the MCP agent ops.
 */

export interface Mentionable {
  id: string
  name: string
  kind: 'person' | 'agent'
}

const QUOTED_MENTION = /@"([^"]+)"/g
const PLAIN_MENTION = /@([A-Za-z0-9_-]+)/g

function makeComment(author: Author, text: string, known: Mentionable[], now: string): Comment {
  return { id: newId(), author, text, mentions: parseMentions(text, known), createdAt: now }
}

/** Creates a thread with a first comment and appends it to the board. */
export function addThread(b: Board, anchor: Thread['anchor'], author: Author, text: string, known: Mentionable[], now: string = nowIso()): Thread {
  const t: Thread = {
    id: newId(),
    anchor: { ...anchor },
    resolved: false,
    createdAt: now,
    comments: [makeComment(author, text, known, now)]
  }
  b.threads.push(t)
  return t
}

/** Appends a reply to a thread. Returns the new comment, or null when the thread is gone. */
export function addReply(b: Board, threadId: string, author: Author, text: string, known: Mentionable[], now: string = nowIso()): Comment | null {
  const t = b.threads.find((x) => x.id === threadId)
  if (!t) return null
  const c = makeComment(author, text, known, now)
  t.comments.push(c)
  return c
}

/** Rewrites a comment's text and mentions. Only the original author may edit. */
export function editComment(b: Board, threadId: string, commentId: string, authorId: string, text: string, known: Mentionable[], now: string = nowIso()): boolean {
  const c = b.threads.find((x) => x.id === threadId)?.comments.find((x) => x.id === commentId)
  if (!c || c.deleted || c.author.id !== authorId) return false
  c.text = text
  c.mentions = parseMentions(text, known)
  c.editedAt = now
  return true
}

/**
 * Soft-deletes a comment (only by its author): clears its text and marks it deleted. When no
 * live comments remain the whole thread is removed.
 */
export function deleteComment(b: Board, threadId: string, commentId: string, authorId: string): boolean {
  const t = b.threads.find((x) => x.id === threadId)
  const c = t?.comments.find((x) => x.id === commentId)
  if (!t || !c || c.deleted || c.author.id !== authorId) return false
  c.deleted = true
  c.text = ''
  c.mentions = []
  if (t.comments.every((x) => x.deleted)) {
    b.threads = b.threads.filter((x) => x.id !== threadId)
  }
  return true
}

export function resolveThread(b: Board, threadId: string, by: Author): boolean {
  const t = b.threads.find((x) => x.id === threadId)
  if (!t) return false
  t.resolved = true
  t.resolvedBy = { ...by }
  return true
}

export function reopenThread(b: Board, threadId: string): boolean {
  const t = b.threads.find((x) => x.id === threadId)
  if (!t) return false
  t.resolved = false
  delete t.resolvedBy
  return true
}

/**
 * Parses `@name` mentions against a list of known people and agents. Matching is
 * case-insensitive; names with spaces must be quoted (`@"Two Words"`). Unknown names are
 * ignored. Returns the mentioned ids in the order they first appear.
 */
export function parseMentions(text: string, known: Mentionable[]): string[] {
  const byName = new Map<string, Mentionable>()
  for (const k of known) if (!byName.has(k.name.toLowerCase())) byName.set(k.name.toLowerCase(), k)

  const hits: { index: number; name: string }[] = []
  for (const re of [QUOTED_MENTION, PLAIN_MENTION]) {
    let m: RegExpExecArray | null
    re.lastIndex = 0
    while ((m = re.exec(text))) hits.push({ index: m.index, name: m[1] })
  }
  hits.sort((a, b) => a.index - b.index)

  const ids: string[] = []
  const used = new Set<string>()
  for (const h of hits) {
    const k = byName.get(h.name.toLowerCase())
    if (k && !used.has(k.id)) {
      used.add(k.id)
      ids.push(k.id)
    }
  }
  return ids
}

function nodeAbs(nodes: NodeRecord[], id: string): { x: number; y: number } {
  const map = new Map(nodes.map((n) => [n.id, n]))
  let n = map.get(id)
  let x = 0
  let y = 0
  const seen = new Set<string>()
  while (n && !seen.has(n.id)) {
    seen.add(n.id)
    x += n.x
    y += n.y
    n = n.parentId ? map.get(n.parentId) : undefined
  }
  return { x, y }
}

/** Absolute board point of a thread pin. Node anchors follow their node (through frame parents). */
export function threadPoint(t: Thread, nodes: NodeRecord[]): { x: number; y: number } {
  if (t.anchor.nodeId) {
    const n = nodes.find((x) => x.id === t.anchor.nodeId)
    if (n) {
      const p = nodeAbs(nodes, n.id)
      return { x: p.x + t.anchor.x, y: p.y + t.anchor.y }
    }
  }
  return { x: t.anchor.x, y: t.anchor.y }
}

/**
 * Filters a board's threads. `open: true` keeps only open threads, `open: false` only
 * resolved ones. `mentions` keeps threads with a live comment mentioning the id; `authorId`
 * keeps threads whose first comment was written by that author.
 */
export function threadsAt(b: Board, opts: { open?: boolean; mentions?: string; authorId?: string } = {}): Thread[] {
  return b.threads.filter((t) => {
    if (opts.open === true && t.resolved) return false
    if (opts.open === false && !t.resolved) return false
    if (opts.mentions && !t.comments.some((c) => !c.deleted && c.mentions.includes(opts.mentions as string))) return false
    if (opts.authorId && t.comments[0]?.author.id !== opts.authorId) return false
    return true
  })
}

/** Converts anchors pinned to deleted nodes into board-point anchors at their last absolute position. */
export function onNodesDeleted(b: Board, deletedIds: string[]): void {
  const del = new Set(deletedIds)
  if (del.size === 0) return
  for (const t of b.threads) {
    if (t.anchor.nodeId && del.has(t.anchor.nodeId)) {
      const p = nodeAbs(b.nodes, t.anchor.nodeId)
      t.anchor = { x: p.x + t.anchor.x, y: p.y + t.anchor.y }
    }
  }
}

/**
 * A board's comments as a Markdown section ("## Comments"), or '' when there are none.
 * titleOf names the node a thread is pinned to.
 */
export function commentsMarkdown(b: Board, titleOf: (nodeId: string) => string | undefined): string {
  const threads = (b.threads ?? []).filter((t) => t.comments.some((c) => !c.deleted))
  if (threads.length === 0) return ''
  const out: string[] = ['## Comments', '']
  for (const t of threads) {
    const on = t.anchor.nodeId ? titleOf(t.anchor.nodeId) : undefined
    out.push(`> **On ${on ? `"${on}"` : 'the board'}**${t.resolved ? ' (resolved)' : ''}`)
    for (const c of t.comments) {
      if (c.deleted) continue
      out.push(`> **${c.author.name}** (${c.createdAt.slice(0, 10)}): ${c.text.replace(/\n/g, '\n> ')}`)
    }
    out.push('')
  }
  return out.join('\n')
}
