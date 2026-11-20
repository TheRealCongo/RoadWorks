import { app, net, shell } from 'electron'
import { execFile } from 'child_process'
import { promises as fsp } from 'fs'
import { join } from 'path'
import { getSecret, setSecret } from '../agent/secrets'
import { state } from '../state'
import type { GithubActivity, GithubState } from '../../shared/github'

/**
 * GitHub for roadmap projects: "Sign in with GitHub" (device flow, so RoadWorks never sees a password),
 * a project's history for agents and the Check GitHub panel, and repo invites the owner confirms.
 * The token is stored encrypted (secrets.ts) and only ever sent to api.github.com.
 */
const TOKEN = 'github.token'
const LOGIN = 'github.login'
const API = 'https://api.github.com'
const SCOPES = 'repo read:user'
/**
 * The app's OAuth app on GitHub (Device Flow on). A Client ID is public; the device flow needs no secret. Each
 * user approves it on their own account.
 */
const CLIENT_ID = 'Ov23ligSsw9msJGj577n'

function send(s: GithubState): void {
  const w = state.win
  if (w && !w.isDestroyed()) w.webContents.send('pb:github.state', s)
}

let flow: { cancelled: boolean } | null = null
let current: GithubState = { connected: false, login: '', pending: null, error: null }

function setState(patch: Partial<GithubState>): GithubState {
  current = { ...current, ...patch }
  send(current)
  return current
}

export async function githubState(): Promise<GithubState> {
  const token = await getSecret(TOKEN)
  const login = (await getSecret(LOGIN)) ?? ''
  return setState({ connected: !!token, login: token ? login : '' })
}

async function form(url: string, body: Record<string, string>): Promise<Record<string, unknown>> {
  const res = await net.fetch(url, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': `RoadWorks/${app.getVersion()}` },
    body: new URLSearchParams(body).toString()
  })
  const j = (await res.json().catch(() => ({}))) as Record<string, unknown>
  if (!res.ok) throw new Error(String(j.error_description ?? j.error ?? `GitHub answered ${res.status}`))
  return j
}

/** Starts the device flow: shows a code, opens github.com/login/device, and waits for the person to approve. */
export async function startSignIn(): Promise<GithubState> {
  if (flow) flow.cancelled = true
  const code = await form('https://github.com/login/device/code', { client_id: CLIENT_ID, scope: SCOPES })
  const userCode = String(code.user_code ?? '')
  const uri = String(code.verification_uri ?? 'https://github.com/login/device')
  const deviceCode = String(code.device_code ?? '')
  let interval = Math.max(5, Number(code.interval) || 5)
  const expires = Date.now() + (Number(code.expires_in) || 900) * 1000
  if (!userCode || !deviceCode) throw new Error('GitHub did not answer with a sign-in code.')
  const mine = { cancelled: false }
  flow = mine
  void shell.openExternal(uri)
  void (async () => {
    while (!mine.cancelled && Date.now() < expires) {
      await new Promise((r) => setTimeout(r, interval * 1000))
      if (mine.cancelled) return
      try {
        const t = await form('https://github.com/login/oauth/access_token', {
          client_id: CLIENT_ID,
          device_code: deviceCode,
          grant_type: 'urn:ietf:params:oauth:grant-type:device_code'
        })
        if (t.error === 'authorization_pending') continue
        if (t.error === 'slow_down') {
          interval += 5
          continue
        }
        if (t.error) throw new Error(String(t.error_description ?? t.error))
        const token = String(t.access_token ?? '')
        if (!token) throw new Error('GitHub did not hand over a token.')
        await setSecret(TOKEN, token)
        const me = await api<{ login: string }>('GET', '/user')
        await setSecret(LOGIN, me.login)
        flow = null
        setState({ connected: true, login: me.login, pending: null, error: null })
        return
      } catch (e) {
        flow = null
        setState({ pending: null, error: (e as Error).message })
        return
      }
    }
    if (!mine.cancelled) {
      flow = null
      setState({ pending: null, error: 'The sign-in code expired. Try again.' })
    }
  })()
  return setState({ pending: { userCode, verificationUri: uri }, error: null })
}

export function cancelSignIn(): GithubState {
  if (flow) flow.cancelled = true
  flow = null
  return setState({ pending: null })
}

export async function signOut(): Promise<GithubState> {
  await setSecret(TOKEN, null)
  await setSecret(LOGIN, null)
  return setState({ connected: false, login: '', error: null })
}

async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  const token = await getSecret(TOKEN)
  const res = await net.fetch(API + path, {
    method,
    headers: {
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': `RoadWorks/${app.getVersion()}`,
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {})
    },
    body: body !== undefined ? JSON.stringify(body) : undefined
  })
  if (res.status === 204) return undefined as T
  const j = await res.json().catch(() => null)
  if (!res.ok) {
    const msg = j && typeof j.message === 'string' ? j.message : `${res.status}`
    if (res.status === 401) throw new Error('GitHub refused the sign-in. Sign in with GitHub again (Settings → GitHub).')
    if (res.status === 404) throw new Error(token ? "GitHub can't find that repo, or your account can't see it." : "GitHub can't find that repo. If it's private, sign in with GitHub first (Settings → GitHub).")
    throw new Error(`GitHub: ${msg}`)
  }
  return j as T
}

const REPO = /^[A-Za-z0-9_.-]{1,100}\/[A-Za-z0-9_.-]{1,100}$/

function checkRepo(repo: string): string {
  if (!REPO.test(repo)) throw new Error('Give the repo as owner/name.')
  return repo
}

/** Runs git in a project folder (hidden, no console window). Null when git or the clone isn't there. */
function git(cwd: string, args: string[]): Promise<string | null> {
  return new Promise((resolve) => {
    execFile('git', args, { cwd, windowsHide: true, timeout: 20_000, maxBuffer: 4 * 1024 * 1024 }, (err, out) => resolve(err ? null : out))
  })
}

async function localHistory(folder: string, since: string): Promise<GithubActivity['commits'] | null> {
  try {
    await fsp.stat(join(folder, '.git'))
  } catch {
    return null
  }
  const out = await git(folder, ['log', `--since=${since}`, '--max-count=200', '--date=iso-strict', '--pretty=format:%H%x1f%an%x1f%ad%x1f%s'])
  if (out === null) return null
  return out
    .split('\n')
    .filter(Boolean)
    .map((l) => {
      const [sha, author, at, message] = l.split('\x1f')
      return { sha: sha.slice(0, 7), author, at, message }
    })
}

/**
 * What happened in a project since a date: releases, merged pull requests, closed and open issues and
 * commits. From GitHub when the project has a repo; commits from the local clone when its folder is one.
 */
export async function activity(opts: { repo?: string; folder?: string; since?: string }): Promise<GithubActivity> {
  const since = opts.since && !Number.isNaN(Date.parse(opts.since)) ? new Date(opts.since).toISOString() : new Date(Date.now() - 90 * 86400_000).toISOString()
  const out: GithubActivity = { repo: opts.repo ?? '', since, source: 'none', releases: [], merged: [], closedIssues: [], openIssues: [], commits: [] }
  if (opts.repo) {
    const repo = checkRepo(opts.repo)
    out.source = 'github'
    const [releases, pulls, issues, commits] = await Promise.all([
      api<{ tag_name: string; name: string | null; published_at: string | null; html_url: string; draft: boolean }[]>('GET', `/repos/${repo}/releases?per_page=30`),
      api<{ number: number; title: string; merged_at: string | null; html_url: string; user: { login: string } | null }[]>(
        'GET',
        `/repos/${repo}/pulls?state=closed&sort=updated&direction=desc&per_page=60`
      ),
      api<{ number: number; title: string; state: string; closed_at: string | null; created_at: string; html_url: string; pull_request?: unknown; labels: { name: string }[] }[]>(
        'GET',
        `/repos/${repo}/issues?state=all&since=${encodeURIComponent(since)}&per_page=100`
      ),
      api<{ sha: string; html_url: string; commit: { message: string; author: { name: string; date: string } | null } }[]>('GET', `/repos/${repo}/commits?since=${encodeURIComponent(since)}&per_page=100`)
    ])
    out.releases = releases.filter((r) => !r.draft && (r.published_at ?? '') >= since).map((r) => ({ tag: r.tag_name, name: r.name ?? r.tag_name, at: r.published_at ?? '', url: r.html_url }))
    out.merged = pulls.filter((p) => p.merged_at && p.merged_at >= since).map((p) => ({ number: p.number, title: p.title, at: p.merged_at!, url: p.html_url, by: p.user?.login ?? '' }))
    const realIssues = issues.filter((i) => !i.pull_request)
    out.closedIssues = realIssues.filter((i) => i.state === 'closed' && (i.closed_at ?? '') >= since).map((i) => ({ number: i.number, title: i.title, at: i.closed_at!, url: i.html_url, labels: i.labels.map((l) => l.name) }))
    out.openIssues = realIssues.filter((i) => i.state === 'open').map((i) => ({ number: i.number, title: i.title, at: i.created_at, url: i.html_url, labels: i.labels.map((l) => l.name) }))
    out.commits = commits.map((c) => ({ sha: c.sha.slice(0, 7), author: c.commit.author?.name ?? '', at: c.commit.author?.date ?? '', message: c.commit.message.split('\n')[0] }))
  } else if (opts.folder) {
    const local = await localHistory(opts.folder, since)
    if (local) {
      out.source = 'local'
      out.commits = local
    }
  }
  return out
}
