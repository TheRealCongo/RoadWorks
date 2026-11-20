import type { Author } from '@shared/model'
import type { Mentionable } from '@shared/threads'
import { useSettings } from '../../store/settings'
import { useWorkspace } from '../../store/workspace'

/** The local person, as a comment author. On a hub board the hub identity replaces this (sync layer). */
export function me(): Author {
  const p = useSettings.getState().settings.profile
  return { id: p.clientId || 'me', name: p.name || 'Me', color: p.color, kind: 'person' }
}

const agents = new Map<string, Mentionable>()

/** Agents (Claude, Codex, ...) register so people can @mention them in threads. */
export function registerMentionTarget(t: Mentionable): void {
  agents.set(t.id, t)
}

export function unregisterMentionTarget(id: string): void {
  agents.delete(id)
}

/** Everyone who can be @mentioned: you, every comment author in the workspace, and registered agents. */
export function mentionTargets(boardId?: string): Mentionable[] {
  const out = new Map<string, Mentionable>()
  const self = me()
  out.set(self.id, { id: self.id, name: self.name, kind: 'person' })
  const boards = useWorkspace.getState().boards
  const ordered = boardId && boards[boardId] ? [boards[boardId], ...Object.values(boards).filter((b) => b.id !== boardId)] : Object.values(boards)
  for (const b of ordered) {
    for (const t of b.threads ?? []) {
      for (const c of t.comments) {
        if (!out.has(c.author.id)) out.set(c.author.id, { id: c.author.id, name: c.author.name, kind: c.author.kind })
      }
    }
  }
  for (const a of agents.values()) if (!out.has(a.id)) out.set(a.id, a)
  return [...out.values()]
}

export interface AgentMention {
  boardId: string
  threadId: string
  commentId: string
  agentId: string
}

const agentListeners = new Set<(e: AgentMention) => void>()

/** The agent runner subscribes here and starts a run when someone @mentions an agent. */
export function onAgentMention(cb: (e: AgentMention) => void): () => void {
  agentListeners.add(cb)
  return () => agentListeners.delete(cb)
}

/** Called after a local comment is posted: tells the agent runner about any agents it mentions. */
export function dispatchAgentMentions(boardId: string, threadId: string, comment: { id: string; mentions: string[] }): number {
  let n = 0
  for (const id of comment.mentions) {
    if (!agents.has(id)) continue
    n++
    for (const cb of agentListeners) {
      try {
        cb({ boardId, threadId, commentId: comment.id, agentId: id })
      } catch (e) {
        console.error('agent mention listener failed', e)
      }
    }
  }
  return n
}

/** How to write a name as a mention: quoted when it has spaces or other punctuation. */
export function mentionText(name: string): string {
  return /^[A-Za-z0-9_-]+$/.test(name) ? `@${name}` : `@"${name}"`
}
