import { useEffect, useState } from 'react'
import type { AiAppsStatus } from '@shared/launcher'
import { Copy, Plug } from 'lucide-react'
import { useSettings } from '../../store/settings'
import { notify } from '../../store/notices'
import { useRuns } from './runs'

function Snippets(): JSX.Element {
  const [s, setS] = useState<{ json: string; toml: string; http: string } | null>(null)
  const [tab, setTab] = useState<'json' | 'toml' | 'http'>('json')
  useEffect(() => {
    void window.pb.agent.snippets().then(setS)
  }, [])
  if (!s) return <></>
  return (
    <div className="pb-agents-snippets">
      <div className="pb-seg">
        <button className={tab === 'json' ? 'on' : ''} onClick={() => setTab('json')}>JSON (most clients)</button>
        <button className={tab === 'toml' ? 'on' : ''} onClick={() => setTab('toml')}>TOML (Codex)</button>
        <button className={tab === 'http' ? 'on' : ''} onClick={() => setTab('http')}>HTTP</button>
      </div>
      <pre>{s[tab]}</pre>
      <button
        className="pb-btn small"
        onClick={() => {
          void navigator.clipboard.writeText(s[tab])
          notify('ok', 'Copied.')
        }}
      >
        <Copy size={13} /> Copy
      </button>
    </div>
  )
}

/** "Claude Code", "Claude Code and Hermes", "Codex, Cursor and Hermes". */
function names(list: string[]): string {
  return list.length < 2 ? list.join('') : `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`
}

/** Settings > Agents: the write switch, AI apps through BaseWorks, copy-paste setup, runner settings, activity. */
export function AgentsTab(): JSX.Element {
  const settings = useSettings((s) => s.settings)
  const set = useSettings((s) => s.set)
  const activity = useRuns((s) => s.activity)
  // BaseWorks rewrites its file while RoadWorks runs, so it is read each time the tab opens.
  const [ai, setAi] = useState<AiAppsStatus | null>(null)
  const [hasKey, setHasKey] = useState(false)
  const [key, setKey] = useState('')
  const refresh = (): void => {
    void window.pb.agent.hasEndpointKey().then(setHasKey)
  }
  useEffect(() => {
    void window.pb.agent.aiApps().then(setAi)
    refresh()
  }, [])
  const a = settings.agent
  const openSuite = (): void => {
    window.pb.agent.openSuite().catch((e: unknown) => {
      notify('error', `Couldn't open BaseWorks: ${String((e as Error)?.message ?? e).replace(/^Error invoking remote method '[^']+': (\w*Error: )?/, '')}`)
    })
  }
  return (
    <div className="pb-agents-tab">
      <label className="pb-check-row">
        <input type="checkbox" checked={settings.agentsCanEdit} onChange={(e) => void set({ agentsCanEdit: e.target.checked })} />
        <span>
          <strong>Agents can edit boards</strong>
          <small>Off: agents can still read boards and render them, but every change is refused.</small>
        </span>
      </label>

      <h4>Connect an agent</h4>
      {ai?.suitePath ? (
        <>
          <p className="pb-modal-hint">AI apps reach RoadWorks through BaseWorks, which connects them to all your Works apps at once.</p>
          <div className="pb-agents-suite">
            <div>
              <strong>{ai.connected.length ? `Connected to ${names(ai.connected)}.` : 'Not connected to an AI app yet.'}</strong>
              <small>As BaseWorks last saw it.</small>
            </div>
            <button className="pb-btn small primary" onClick={openSuite}>
              <Plug size={13} /> Connect in BaseWorks
            </button>
          </div>
        </>
      ) : ai?.managed ? (
        <p className="pb-modal-hint">Update BaseWorks to connect AI apps from its AI apps page.</p>
      ) : ai ? (
        <p className="pb-modal-hint">Install RoadWorks through BaseWorks to connect AI apps in one click, or copy the setup below into your AI app.</p>
      ) : null}
      <details>
        <summary>Another MCP client</summary>
        <Snippets />
      </details>

      <h4>Agent panel</h4>
      <div className="pb-agents-endpoint">
        <label className="pb-field">
          <span>Endpoint API</span>
          <select value={a.endpoint.api} onChange={(e) => void set({ agent: { ...a, endpoint: { ...a.endpoint, api: e.target.value as 'openai' | 'anthropic' } } })}>
            <option value="openai">OpenAI-compatible (DeepSeek, OpenRouter, Ollama, LM Studio…)</option>
            <option value="anthropic">Anthropic Messages</option>
          </select>
        </label>
        <label className="pb-field">
          <span>Base URL</span>
          <input value={a.endpoint.baseUrl} onChange={(e) => void set({ agent: { ...a, endpoint: { ...a.endpoint, baseUrl: e.target.value } } })} onKeyDown={(e) => e.stopPropagation()} />
        </label>
        <label className="pb-field">
          <span>Model</span>
          <input value={a.endpoint.model} onChange={(e) => void set({ agent: { ...a, endpoint: { ...a.endpoint, model: e.target.value } } })} onKeyDown={(e) => e.stopPropagation()} />
        </label>
        <label className="pb-field">
          <span>Name in comments</span>
          <input value={a.endpoint.name} onChange={(e) => void set({ agent: { ...a, endpoint: { ...a.endpoint, name: e.target.value } } })} onKeyDown={(e) => e.stopPropagation()} />
        </label>
        <label className="pb-field">
          <span>API key {hasKey ? '(saved)' : ''}</span>
          <div className="pb-row">
            <input type="password" value={key} placeholder={hasKey ? '••••••••' : 'Stored encrypted on this PC'} onChange={(e) => setKey(e.target.value)} onKeyDown={(e) => e.stopPropagation()} />
            <button className="pb-btn small" disabled={!key} onClick={async () => { await window.pb.agent.setEndpointKey(key.trim()); setKey(''); refresh(); notify('ok', 'Key saved.') }}>Save</button>
            {hasKey && <button className="pb-btn small" onClick={async () => { await window.pb.agent.setEndpointKey(null); refresh() }}>Remove</button>}
          </div>
        </label>
        <label className="pb-field">
          <span>Custom command</span>
          <input
            value={a.customCommand}
            placeholder="my-agent --mcp {mcp_config} --prompt-file {prompt_file}"
            onChange={(e) => void set({ agent: { ...a, customCommand: e.target.value } })}
            onKeyDown={(e) => e.stopPropagation()}
          />
        </label>
      </div>

      <h4>Recent agent activity</h4>
      {activity.length === 0 ? (
        <p className="pb-modal-hint">No agent calls yet this session.</p>
      ) : (
        <ul className="pb-agents-log">
          {activity.slice(0, 25).map((x, i) => (
            <li key={i} className={x.ok ? '' : 'bad'}>
              <span className="when">{new Date(x.at).toLocaleTimeString()}</span> <strong>{x.client}</strong> {x.tool} <span className="detail">{x.detail}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
