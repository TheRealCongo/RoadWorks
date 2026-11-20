import { create } from 'zustand'
import type { AgentActivity, AgentRunEvent, AgentRunnerKind } from '@shared/api'
import { newId } from '@shared/ids'
import { addReply } from '@shared/threads'
import { useWorkspace, history } from '../../store/workspace'
import { useSettings } from '../../store/settings'
import { notify } from '../../store/notices'
import { agentAuthor } from './executor'

export interface Run {
  runId: string
  runner: AgentRunnerKind
  runnerName: string
  prompt: string
  boardId: string | null
  startedAt: string
  events: AgentRunEvent[]
  done: boolean
  ok?: boolean
  final?: string
  thread?: { boardId: string; threadId: string }
}

export const RUNNER_LABEL: Record<AgentRunnerKind, string> = { claude: 'Claude Code', codex: 'Codex', endpoint: 'Endpoint', custom: 'Custom command' }

export const useRuns = create<{ runs: Run[]; activity: AgentActivity[] }>(() => ({ runs: [], activity: [] }))

const patch = (runId: string, fn: (r: Run) => Run): void =>
  useRuns.setState((s) => ({ runs: s.runs.map((r) => (r.runId === runId ? fn(r) : r)) }))

let wired = false
export function wireRuns(): void {
  if (wired || !window.pb?.agent) return
  wired = true
  window.pb.agent.onRun((e) => {
    patch(e.runId, (r) => {
      const next = { ...r, events: e.kind === 'start' ? r.events : [...r.events, e] }
      if (e.kind === 'done') {
        next.done = true
        next.ok = e.ok
        next.final = e.text ?? [...r.events].reverse().find((x) => x.kind === 'text')?.['text' as never]
        void finished(next)
      }
      return next
    })
  })
  window.pb.agent.onActivity((a) => useRuns.setState((s) => ({ activity: [a, ...s.activity].slice(0, 60) })))
}

/** A run that answered an @mention posts its last message back into the thread. */
async function finished(r: Run): Promise<void> {
  if (r.boardId) history.sealGroup(r.boardId, 'run:' + r.runId)
  if (!r.thread) return
  const text = (r.final ?? '').trim() || (r.ok ? 'Done.' : 'I could not finish that; see the Agent panel.')
  const b = useWorkspace.getState().boards[r.thread.boardId]
  if (!b) return
  useWorkspace.getState().change(b.id, (d) => {
    addReply(d, r.thread!.threadId, agentAuthor(r.runnerName), text.slice(0, 4000), [])
  }, undefined, { origin: 'agent', group: 'run:' + r.runId })
}

/** Starts an agent run on the open board. Returns the run id. */
export async function startRun(opts: { prompt: string; runner?: AgentRunnerKind; includeSelection?: boolean; thread?: { boardId: string; threadId: string }; boardId?: string }): Promise<string | null> {
  wireRuns()
  const settings = useSettings.getState().settings
  const runner = opts.runner ?? settings.agent.runner
  const s = useWorkspace.getState()
  const boardId = opts.boardId ?? s.currentBoardId
  const b = boardId ? s.boards[boardId] : null
  if (!b) {
    notify('warn', 'Open a board first.')
    return null
  }
  if (!settings.agentsCanEdit) notify('warn', 'Agents can only read boards right now (Settings > Agents).')
  const lines = [
    `You are working in RoadWorks, a whiteboard app, through the "roadworks" MCP tools. The user has board "${b.title}" (id ${b.id}) open.`,
    opts.includeSelection && (s.selection.length || s.strokeSelection.length) ? `They selected node ids [${s.selection.join(', ')}] and stroke ids [${s.strokeSelection.join(', ')}]: "this" means those (get_selection has them in full).` : '',
    'Call get_context and read_board first, place new work beside what is there, and call render to check the result before you finish. Finish with one or two sentences saying what you did.',
    '',
    opts.prompt
  ].filter((l) => l !== '')
  const runId = newId()
  const runnerName = runner === 'endpoint' ? settings.agent.endpoint.name || 'Endpoint' : runner === 'claude' ? 'Claude' : runner === 'codex' ? 'Codex' : 'Agent'
  useRuns.setState((st) => ({
    runs: [{ runId, runner, runnerName, prompt: opts.prompt, boardId: b.id, startedAt: new Date().toISOString(), events: [], done: false, thread: opts.thread }, ...st.runs].slice(0, 30)
  }))
  history.seal(b.id)
  await window.pb.agent.run({ runId, runner, prompt: lines.join('\n'), settings: settings.agent })
  return runId
}

export function stopRun(runId: string): void {
  void window.pb.agent.stop(runId)
}

/** Undoes everything a run changed, if nothing else changed the board since. */
export function undoRun(r: Run): void {
  if (!r.boardId) return
  const s = useWorkspace.getState()
  if (s.currentBoardId !== r.boardId) s.navigate(r.boardId)
  if (history.topGroup(r.boardId) === 'run:' + r.runId) s.undo()
  else notify('warn', 'The board changed after this run; undo step by step with Ctrl+Z.')
}

export function canUndoRun(r: Run): boolean {
  return !!r.boardId && history.topGroup(r.boardId) === 'run:' + r.runId
}
