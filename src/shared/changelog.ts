/**
 * What's new: the CHANGELOG.md shipped with RoadWorks, read as one section per version ("## 2.2.0", newest first)
 * holding "- " bullets. HTML comments (notes for whoever writes it) and any other text are left out.
 */
export interface ChangelogSection {
  version: string
  notes: string[]
}

export function parseChangelog(text: string): ChangelogSection[] {
  const out: ChangelogSection[] = []
  let cur: ChangelogSection | null = null
  for (const line of text.replace(/<!--[\s\S]*?-->/g, '').split(/\r?\n/)) {
    const head = /^##\s+v?(\S+)/.exec(line)
    if (head) out.push((cur = { version: head[1], notes: [] }))
    else if (/^#\s/.test(line)) cur = null
    else if (cur && /^[-*]\s+/.test(line)) cur.notes.push(line.replace(/^[-*]\s+/, '').trim())
    // a bullet that wraps onto indented lines
    else if (cur && cur.notes.length && /^\s+\S/.test(line)) cur.notes[cur.notes.length - 1] += ` ${line.trim()}`
  }
  return out
}

/** One step of the welcome tour: a "## " section of WELCOME.md, each line under it a paragraph. */
export interface WelcomeStep {
  heading: string
  text: string[]
}

/** WELCOME.md, shipped beside CHANGELOG.md: the tour shown on the first open. HTML comments are left out. */
export function parseWelcome(text: string): WelcomeStep[] {
  const out: WelcomeStep[] = []
  let cur: WelcomeStep | null = null
  for (const raw of text.replace(/<!--[\s\S]*?-->/g, '').split(/\r?\n/)) {
    const line = raw.trim()
    const head = /^##\s+(.+)$/.exec(line)
    if (head) out.push((cur = { heading: head[1].trim(), text: [] }))
    else if (/^#\s/.test(line)) cur = null
    else if (cur && line) cur.text.push(line.replace(/^[-*]\s+/, ''))
  }
  return out.filter((s) => s.text.length)
}

/** What RoadWorks shows when it opens: the welcome tour or What's new. */
export type StartNotes = { kind: 'welcome'; version: string; steps: WelcomeStep[] } | { kind: 'news'; version: string; sections: ChangelogSection[] }

/**
 * The rule, from the version this profile last recorded: none yet (the first open, or a copy from before versions
 * were recorded) → the welcome tour, never the changelog; an older one → What's new; the same → nothing.
 */
export function startNotes(lastSeen: string | null, current: string, changelog: string, welcome: string): StartNotes | null {
  if (lastSeen === current) return null
  if (!lastSeen) {
    const steps = parseWelcome(welcome)
    return steps.length ? { kind: 'welcome', version: current, steps } : null
  }
  const sections = notesSince(changelog, lastSeen, current)
  return sections.length ? { kind: 'news', version: current, sections } : null
}

/**
 * The sections to show on first opening `current`: from it down to (not including) the last version this member
 * saw, usually just one. Only `current`'s when the last one is unknown; none when `current` has no section or
 * the member went back to an older version.
 */
export function notesSince(text: string, lastSeen: string | null, current: string): ChangelogSection[] {
  const sections = parseChangelog(text).filter((s) => s.notes.length)
  const i = sections.findIndex((s) => s.version === current)
  if (i < 0 || lastSeen === current) return []
  const j = lastSeen ? sections.findIndex((s) => s.version === lastSeen) : -1
  if (j >= 0 && j < i) return []
  return sections.slice(i, j > i ? j : i + 1)
}
