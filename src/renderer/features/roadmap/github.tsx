import { useEffect, useState } from 'react'
import { ExternalLink, GitBranch, LogOut, RefreshCw } from 'lucide-react'
import type { GithubActivity, GithubState } from '@shared/github'
import { create } from 'zustand'
import { Modal } from '../../ui/dialogs'
import { notify } from '../../store/notices'

const clean = (e: unknown): string => String((e as Error).message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')

export const useGithub = create<{ state: GithubState | null }>(() => ({ state: null }))

let started = false
export function startGithubSync(): void {
  if (started) return
  started = true
  window.pb.github.onState((s) => useGithub.setState({ state: s }))
  void window.pb.github.state().then((s) => useGithub.setState({ state: s }))
}

/** Settings > GitHub: sign in with a one-time code; private repos then work for the project history. */
export function GithubTab(): JSX.Element {
  const s = useGithub((x) => x.state)
  useEffect(() => void window.pb.github.state().then((g) => useGithub.setState({ state: g })), [])
  if (!s) return <p className="rm-meta">Loading…</p>
  const run = (p: Promise<GithubState>): void => void p.then((g) => useGithub.setState({ state: g }), (e) => notify('warn', clean(e)))
  return (
    <div className="rm-form">
      <p className="rm-meta">
        Signing in lets RoadWorks read your projects' private repos (for the Check GitHub panel and agents' roadmap updates). Your sign-in is stored encrypted on this PC and
        only sent to GitHub.
      </p>
      {s.connected ? (
        <div className="pb-field">
          <span>
            <b>Signed in as {s.login || 'GitHub user'}</b>
          </span>
          <button className="pb-btn small" onClick={() => run(window.pb.github.signOut())}>
            <LogOut size={13} /> Sign out
          </button>
        </div>
      ) : s.pending ? (
        <div className="pb-field gh-code">
          <span>
            <b>Enter this code on GitHub</b>
            <br />
            <span className="rm-meta">
              A browser tab opened at <code>{s.pending.verificationUri}</code>. RoadWorks finishes signing in by itself once you approve.
            </span>
          </span>
          <code className="gh-usercode">{s.pending.userCode}</code>
          <button className="pb-btn small" onClick={() => void navigator.clipboard.writeText(s.pending!.userCode).then(() => notify('ok', 'Code copied.'))}>
            Copy
          </button>
          <button className="pb-btn small ghost" onClick={() => run(window.pb.github.cancel())}>
            Cancel
          </button>
        </div>
      ) : (
        <div className="pb-field">
          <span>
            <b>Not signed in</b>
            <br />
            <span className="rm-meta">Sign in with your own GitHub account. Public repos work without signing in.</span>
          </span>
          <button className="pb-btn small primary" onClick={() => run(window.pb.github.signIn())}>
            <GitBranch size={13} /> Sign in with GitHub
          </button>
        </div>
      )}
      {s.error && <p className="rm-meta bad">{s.error}</p>}
    </div>
  )
}

const LAST_KEY = (who: string): string => `pb-gh-checked:${who}`

function Section<T>({ title, items, row }: { title: string; items: T[]; row(x: T): JSX.Element }): JSX.Element | null {
  if (!items.length) return null
  return (
    <section className="gh-section">
      <h3>
        {title} <span className="rm-count">{items.length}</span>
      </h3>
      <ul>{items.map(row)}</ul>
    </section>
  )
}

const day = (iso: string): string => (iso ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : '')
const open = (url: string) => (e: React.MouseEvent) => {
  e.preventDefault()
  void window.pb.app.openExternal(url)
}

/**
 * What happened in a project's repo since you last looked (or a chosen range): releases, merged pull
 * requests, closed and open issues and commits. Agents read the same thing through github_history.
 */
export function GithubPanel({ project, onClose }: { project: string; onClose(): void }): JSX.Element {
  const who = `local:${project}`
  const last = ((): string | null => {
    try {
      return localStorage.getItem(LAST_KEY(who))
    } catch {
      return null
    }
  })()
  const [range, setRange] = useState<string>(last ? 'last' : '30')
  const [data, setData] = useState<GithubActivity | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const since = range === 'last' && last ? last : new Date(Date.now() - Number(range === 'last' ? 30 : range) * 86400_000).toISOString()
  const load = (): void => {
    setErr(null)
    setData(null)
    window.pb.github.activity({ project }, since).then(setData, (e) => setErr(clean(e)))
  }
  useEffect(load, [range])
  const markSeen = (): void => {
    try {
      localStorage.setItem(LAST_KEY(who), new Date().toISOString())
    } catch {
      // not important
    }
    onClose()
  }
  const empty = data && !data.releases.length && !data.merged.length && !data.closedIssues.length && !data.openIssues.length && !data.commits.length
  return (
    <Modal title={`GitHub${data?.repo ? ` · ${data.repo}` : ''}`} onClose={onClose} wide>
      <div className="rm-form gh-panel">
        <div className="gh-bar">
          <label className="rm-scroll-pick">
            Since
            <select value={range} onChange={(e) => setRange(e.target.value)}>
              {last && <option value="last">your last check ({day(last)})</option>}
              <option value="7">7 days</option>
              <option value="30">30 days</option>
              <option value="90">90 days</option>
              <option value="365">a year</option>
            </select>
          </label>
          <button className="pb-btn small ghost" onClick={load}>
            <RefreshCw size={13} /> Refresh
          </button>
        </div>
        {err && <p className="rm-notice">{err}</p>}
        {!data && !err && <p className="rm-meta">Asking GitHub…</p>}
        {data?.source === 'local' && <p className="rm-meta">From the project's folder on this PC (git log). Add the repo in Edit project for pull requests, issues and releases.</p>}
        {data?.source === 'none' && <p className="rm-notice">This project has no GitHub repo. Add one in Edit project.</p>}
        {empty && data?.source !== 'none' && <p className="rm-meta">Nothing new in this range.</p>}
        {data && (
          <>
            <Section title="Releases" items={data.releases} row={(r) => <li key={r.tag}><a href={r.url} onClick={open(r.url)}>{r.name}</a> <span className="rm-meta">{day(r.at)}</span></li>} />
            <Section title="Merged pull requests" items={data.merged} row={(p) => <li key={p.number}><a href={p.url} onClick={open(p.url)}>#{p.number} {p.title}</a> <span className="rm-meta">{p.by} · {day(p.at)}</span></li>} />
            <Section title="Closed issues" items={data.closedIssues} row={(i) => <li key={i.number}><a href={i.url} onClick={open(i.url)}>#{i.number} {i.title}</a> <span className="rm-meta">{day(i.at)}</span></li>} />
            <Section title="Open issues" items={data.openIssues} row={(i) => <li key={i.number}><a href={i.url} onClick={open(i.url)}>#{i.number} {i.title}</a> <span className="rm-meta">{i.labels.join(', ')}</span></li>} />
            <Section title="Commits" items={data.commits} row={(c) => <li key={c.sha}><code>{c.sha}</code> {c.message} <span className="rm-meta">{c.author} · {day(c.at)}</span></li>} />
          </>
        )}
        <p className="rm-meta">Tip: ask your agent to "update the roadmap from GitHub". It reads this same history (github_history) and cites the pull request or commit as each card's proof.</p>
        <div className="pb-modal-actions rm-actions">
          <span className="rm-spacer" />
          <button type="button" onClick={onClose}>Close</button>
          <button type="button" className="primary" onClick={markSeen} disabled={!data}>
            Mark as seen
          </button>
        </div>
      </div>
    </Modal>
  )
}

export function RepoChip({ repo }: { repo: string }): JSX.Element {
  const url = `https://github.com/${repo}`
  return (
    <a className="rm-chip gh-chip" href={url} onClick={open(url)} title="Open on GitHub">
      <GitBranch size={12} /> {repo} <ExternalLink size={11} />
    </a>
  )
}
