/** GitHub as RoadWorks sees it: the sign-in state and a project's recent history. */

export interface GithubState {
  connected: boolean
  login: string
  /** A sign-in waiting for the person to enter this code on github.com. */
  pending: { userCode: string; verificationUri: string } | null
  error: string | null
}

export interface GithubActivity {
  repo: string
  since: string
  /** Where it came from: GitHub's API, the project's local clone, or nowhere (no repo, no clone). */
  source: 'github' | 'local' | 'none'
  releases: { tag: string; name: string; at: string; url: string }[]
  merged: { number: number; title: string; at: string; url: string; by: string }[]
  closedIssues: { number: number; title: string; at: string; url: string; labels: string[] }[]
  openIssues: { number: number; title: string; at: string; url: string; labels: string[] }[]
  commits: { sha: string; author: string; at: string; message: string }[]
}
