import { useEffect, useState } from 'react'
import type { AgentRunnerKind } from '@shared/api'
import { Bot, Square, Undo2, Settings2, Wrench, Check, X, Loader2, Sparkles } from 'lucide-react'
import { useSettings } from '../../store/settings'
import { useWorkspace } from '../../store/workspace'
import { useSettingsDialog } from '../settings/SettingsDialog'
import { RUNNER_LABEL, canUndoRun, startRun, stopRun, undoRun, useRuns, wireRuns, type Run } from './runs'

const EXAMPLES = [
  'Make a project roadmap for this board: three phases in frames, with milestones and a timeline arrow.',
  'Draw a mission graphic: an SVG banner with our unit name and a simple crest.',
  'Sort these cards into frames by status and add a summary note.'
]

function RunView({ r }: { r: Run }): JSX.Element {
  const [, force] = useState(0)
  useEffect(() => {
    // Re-check "Undo run" when the board changes.
    return useWorkspace.subscribe(() => force((n) => n + 1))
  }, [])
  const tools = r.events.filter((e) => e.kind === 'tool')
  return (
    <div className={`pb-run ${r.done ? (r.ok ? 'ok' : 'failed') : 'busy'}`} data-run={r.runId}>
      <div className="pb-run-head">
        <span className="pb-run-who">{r.runnerName}</span>
        <span className="pb-run-state">
          {!r.done ? <><Loader2 size={12} className="spin" /> working</> : r.ok ? <><Check size={12} /> done</> : <><X size={12} /> stopped</>}
        </span>
        {!r.done && (
          <button className="pb-icon-btn" title="Stop" onClick={() => stopRun(r.runId)}>
            <Square size={13} />
          </button>
        )}
        {r.done && canUndoRun(r) && (
          <button className="pb-btn small" title="Undo everything this run changed" onClick={() => undoRun(r)}>
            <Undo2 size={13} /> Undo run
          </button>
        )}
      </div>
      <p className="pb-run-prompt">{r.thread ? `(comment) ${r.prompt}` : r.prompt}</p>
      {tools.length > 0 && (
        <div className="pb-run-tools">
          {tools.map((t, i) => (
            <span key={i} className={`pb-run-tool ${t.kind === 'tool' && t.ok === false ? 'bad' : ''}`}>
              <Wrench size={10} /> {t.kind === 'tool' ? t.tool : ''}
            </span>
          ))}
        </div>
      )}
      {r.events
        .filter((e) => e.kind === 'text' || e.kind === 'error')
        .slice(-6)
        .map((e, i) => (
          <p key={i} className={`pb-run-text ${e.kind}`}>{e.kind === 'text' || e.kind === 'error' ? e.text : ''}</p>
        ))}
    </div>
  )
}

/** Ask Claude Code, Codex, an endpoint or a custom command to work on the open board. */
export function AgentPanel(): JSX.Element {
  const runs = useRuns((s) => s.runs)
  const settings = useSettings((s) => s.settings)
  const set = useSettings((s) => s.set)
  const [prompt, setPrompt] = useState('')
  const [withSel, setWithSel] = useState(true)
  const [avail, setAvail] = useState<Record<string, boolean>>({})
  const hasSel = useWorkspace((s) => s.selection.length + s.strokeSelection.length > 0)
  useEffect(() => {
    wireRuns()
    void window.pb.agent.runners().then(setAvail).catch(() => {})
  }, [])
  const runner = settings.agent.runner
  const busy = runs.some((r) => !r.done)
  const go = async (): Promise<void> => {
    const p = prompt.trim()
    if (!p) return
    const id = await startRun({ prompt: p, includeSelection: withSel })
    if (id) setPrompt('')
  }
  const label = (k: AgentRunnerKind): string => (k === 'endpoint' ? settings.agent.endpoint.name || 'Endpoint' : RUNNER_LABEL[k])
  return (
    <div className="pb-agent">
      <div className="pb-agent-runner">
        <Bot size={15} />
        <select value={runner} aria-label="Agent" onChange={(e) => void set({ agent: { ...settings.agent, runner: e.target.value as AgentRunnerKind } })}>
          {(['claude', 'codex', 'endpoint', 'custom'] as AgentRunnerKind[]).map((k) => (
            <option key={k} value={k}>
              {label(k)}
              {(k === 'claude' || k === 'codex') && avail[k] === false ? ' (not installed)' : ''}
            </option>
          ))}
        </select>
        <button className="pb-icon-btn" title="Agent settings" onClick={() => useSettingsDialog.getState().show('agents')}>
          <Settings2 size={15} />
        </button>
      </div>
      <div className="pb-agent-ask">
        <textarea
          value={prompt}
          rows={4}
          placeholder={`Ask ${label(runner)} to draw, plan or tidy this board… (Ctrl+Enter)`}
          aria-label="Prompt"
          onChange={(e) => setPrompt(e.target.value)}
          onKeyDown={(e) => {
            e.stopPropagation()
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
              e.preventDefault()
              void go()
            }
          }}
        />
        <div className="pb-agent-ask-row">
          <label className={hasSel ? '' : 'dim'}>
            <input type="checkbox" checked={withSel} onChange={(e) => setWithSel(e.target.checked)} /> Use the selection
          </label>
          <button className="pb-btn primary small" disabled={!prompt.trim()} onClick={() => void go()}>
            <Sparkles size={13} /> {busy ? 'Run another' : 'Run'}
          </button>
        </div>
        {!settings.agentsCanEdit && <p className="pb-agent-warn">Agents can only read boards. Turn editing on in Settings &gt; Agents.</p>}
      </div>
      {runs.length === 0 ? (
        <div className="pb-agent-empty">
          <p>Agents work on your boards through RoadWorks’s built-in MCP tools. Everything a run changes is one undo step.</p>
          {EXAMPLES.map((x) => (
            <button key={x} className="pb-agent-example" onClick={() => setPrompt(x)}>
              {x}
            </button>
          ))}
        </div>
      ) : (
        <div className="pb-agent-runs">
          {runs.map((r) => (
            <RunView key={r.runId} r={r} />
          ))}
        </div>
      )}
    </div>
  )
}
