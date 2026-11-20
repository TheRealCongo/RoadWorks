import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import { join } from 'path'
import { notesSince, parseChangelog, parseWelcome, startNotes } from '../../../src/shared/changelog'
import pkg from '../../../package.json'

const text = `<!--
Notes for the writer: never shown.
- not a bullet anyone sees
-->
# Changelog

Intro text that is not a section.

## 2.2.0

- **Big one.** Plain words.
- Second line that wraps
  onto the next line.

## 2.1.1

- A fix.

## 2.1.0

- Older.
`

describe('What\'s new from CHANGELOG.md', () => {
  it('reads one section of bullets per version, without the comment or the intro', () => {
    expect(parseChangelog(text)).toEqual([
      { version: '2.2.0', notes: ['**Big one.** Plain words.', 'Second line that wraps onto the next line.'] },
      { version: '2.1.1', notes: ['A fix.'] },
      { version: '2.1.0', notes: ['Older.'] }
    ])
  })

  it('shows the running version, plus any skipped since the last one seen, never twice', () => {
    const versions = (last: string | null, current: string): string[] => notesSince(text, last, current).map((s) => s.version)
    expect(versions('2.1.1', '2.2.0')).toEqual(['2.2.0'])
    expect(versions('2.1.0', '2.2.0')).toEqual(['2.2.0', '2.1.1'])
    // upgrading from a version that never recorded what it showed: just the current notes
    expect(versions(null, '2.2.0')).toEqual(['2.2.0'])
    expect(versions('1.0.0-beta.1', '2.2.0')).toEqual(['2.2.0'])
    expect(versions('2.2.0', '2.2.0')).toEqual([])
    // back on an older version, or one the changelog doesn't list
    expect(versions('2.2.0', '2.1.1')).toEqual([])
    expect(versions('2.1.1', '9.9.9')).toEqual([])
  })

  it('the shipped CHANGELOG.md has notes for this version and keeps its writing note hidden', () => {
    const shipped = readFileSync(join(__dirname, '../../../CHANGELOG.md'), 'utf8')
    expect(shipped.trimStart().startsWith('<!--')).toBe(true)
    const notes = notesSince(shipped, null, pkg.version)
    expect(notes.map((s) => s.version)).toEqual([pkg.version])
    expect(notes[0].notes.length).toBeGreaterThan(0)
    expect(JSON.stringify(notes)).not.toMatch(/never shown|plain\s+words: a few/)
  })
})

const welcome = `<!--
Writer's note: never shown.
## Not a step
-->
# Welcome to RoadWorks

## Pages
The tabs along the bottom.
The tabs along the top.

## History
Bring a board **back**.

## Empty section
`

describe('the welcome tour from WELCOME.md, on the first open', () => {
  it('reads one step per "## " section, a paragraph per line, without the comment, the title or empty sections', () => {
    expect(parseWelcome(welcome)).toEqual([
      { heading: 'Pages', text: ['The tabs along the bottom.', 'The tabs along the top.'] },
      { heading: 'History', text: ['Bring a board **back**.'] }
    ])
  })

  it('first open (no version recorded, as on a new profile or a 2.1.0 copy): the tour, never the changelog', () => {
    const first = startNotes(null, '2.2.0', text, welcome)
    expect(first).toEqual({ kind: 'welcome', version: '2.2.0', steps: parseWelcome(welcome) })
    expect(JSON.stringify(first)).not.toContain('Big one')
  })

  it('once the tour is finished or skipped (this version recorded), the next open shows nothing', () => {
    expect(startNotes('2.2.0', '2.2.0', text, welcome)).toBeNull()
  })

  it('an older recorded version: What\'s new, exactly as before', () => {
    expect(startNotes('2.1.1', '2.2.0', text, welcome)).toEqual({ kind: 'news', version: '2.2.0', sections: notesSince(text, '2.1.1', '2.2.0') })
    expect(startNotes('2.1.0', '2.2.0', text, welcome)).toEqual({ kind: 'news', version: '2.2.0', sections: notesSince(text, '2.1.0', '2.2.0') })
    // back on an older version: nothing
    expect(startNotes('2.2.0', '2.1.1', text, welcome)).toBeNull()
  })

  it('without a WELCOME.md the first open shows nothing (and main records the version)', () => {
    expect(startNotes(null, '2.2.0', text, '')).toBeNull()
  })

  it('the shipped WELCOME.md: 5 to 7 plain steps of a line or two, its note hidden, no internal names', () => {
    const shipped = readFileSync(join(__dirname, '../../../WELCOME.md'), 'utf8')
    expect(shipped.trimStart().startsWith('<!--')).toBe(true)
    const steps = parseWelcome(shipped)
    expect(steps.length).toBeGreaterThanOrEqual(5)
    expect(steps.length).toBeLessThanOrEqual(7)
    for (const s of steps) expect([1, 2]).toContain(s.text.length)
    const shown = JSON.stringify(steps)
    expect(shown).not.toMatch(/never shown|Planboard/i)
    for (const page of ['Overview', 'Boards', 'Roadmap', 'Tasks', 'Templates', 'Distribution']) expect(shown).toContain(page)
    expect(shown).not.toMatch(/Messages|teammate/i)
    expect(shown).toMatch(/\.roadworks package/)
    expect(shown).toMatch(/History/)
    expect(shown).toMatch(/Settings → Agents/)
    expect(shown).toMatch(/BaseWorks work folder/)
    expect(shown).toMatch(/BaseWorks keeps RoadWorks up to date/)
  })
})
