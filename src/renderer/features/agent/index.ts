import { Bot } from 'lucide-react'
import { runTool } from './executor'
import { registerSidePanel, useSidePanel } from '../../ui/sidePanels'
import { registerSettingsTab } from '../settings/tabs'
import { registerCommands } from '../palette/commands'
import { registerMentionTarget, onAgentMention } from '../threads/mentions'
import { useWorkspace } from '../../store/workspace'
import { useSettings } from '../../store/settings'
import { AgentPanel } from './AgentPanel'
import { AgentsTab } from './AgentsTab'
import { startRun, wireRuns } from './runs'
import type { AgentRunnerKind } from '@shared/api'

let wired = false

/** Answers the built-in MCP server's tool calls (main forwards them; the renderer owns the boards). */
export function registerAgentBridge(): void {
  if (wired || !window.pb?.agent) return
  wired = true
  window.pb.agent.onCall((id, tool, args, meta) => {
    void runTool(tool, args ?? {}, meta ?? { client: 'Agent' }).then((r) => window.pb.agent.reply(id, r))
  })
  wireRuns()
}

const MENTIONS: { id: string; name: string; runner: AgentRunnerKind }[] = [
  { id: 'agent:claude', name: 'Claude', runner: 'claude' },
  { id: 'agent:codex', name: 'Codex', runner: 'codex' }
]

/** The Agent panel (Ctrl+J), Settings > Agents, @claude / @codex in comments, palette commands. */
export function registerAgents(): void {
  registerSidePanel({ id: 'agent', title: 'Agent', icon: Bot, order: 30, hotkey: { key: 'j', ctrl: true }, Component: AgentPanel })
  registerSettingsTab({ id: 'agents', label: 'Agents', order: 10, Component: AgentsTab })
  for (const m of MENTIONS) registerMentionTarget({ id: m.id, name: m.name, kind: 'agent' })
  const ep = useSettings.getState().settings.agent.endpoint
  registerMentionTarget({ id: 'agent:endpoint', name: (ep.name || 'Endpoint').replace(/\s+/g, ''), kind: 'agent' })
  onAgentMention((e) => {
    const b = useWorkspace.getState().boards[e.boardId]
    const t = b?.threads.find((x) => x.id === e.threadId)
    if (!b || !t) return
    const runner = MENTIONS.find((m) => m.id === e.agentId)?.runner ?? 'endpoint'
    const node = t.anchor.nodeId ? b.nodes.find((n) => n.id === t.anchor.nodeId) : undefined
    const transcript = t.comments.filter((c) => !c.deleted).map((c) => `- ${c.author.name}: ${c.text}`).join('\n')
    const prompt = [
      `You were mentioned in a comment thread (thread id ${t.id}) on board "${b.title}"${node ? `, pinned to node ${node.id} (${node.type})` : ''}.`,
      'Do what the latest comment asks, on the board. Your final message is posted as your reply in the thread, so keep it short.',
      '',
      transcript
    ].join('\n')
    void startRun({ prompt, runner, thread: { boardId: b.id, threadId: t.id }, boardId: b.id })
    useSidePanel.getState().show('agent')
  })
  registerCommands([
    { id: 'agent.panel', title: 'Agent: ask Claude, Codex or an endpoint', section: 'Agents', keys: 'Ctrl+J', keywords: 'ai claude codex mcp draw', run: () => useSidePanel.getState().toggle('agent') },
    { id: 'agent.settings', title: 'Agent settings and Connect', section: 'Agents', keywords: 'mcp claude codex cursor hermes connect', run: () => void import('../settings/SettingsDialog').then((m) => m.useSettingsDialog.getState().show('agents')) }
  ])
}
