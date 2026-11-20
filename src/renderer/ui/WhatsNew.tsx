import { useCallback, useEffect, useState, type ReactNode } from 'react'
import type { WhatsNew } from '@shared/api'
import type { WelcomeStep } from '@shared/changelog'
import { useSettings } from '../store/settings'
import { Modal } from './dialogs'

/** A changelog line with its **bold** and `code` parts. */
function inline(text: string): ReactNode[] {
  return text
    .split(/(\*\*[^*]+\*\*|`[^`]+`)/)
    .filter(Boolean)
    .map((part, i) => (part.startsWith('**') ? <b key={i}>{part.slice(2, -2)}</b> : part.startsWith('`') ? <code key={i}>{part.slice(1, -1)}</code> : part))
}

/** Shown once, the first time RoadWorks opens on a new version. */
export function WhatsNewDialog({ news, onClose }: { news: WhatsNew; onClose(): void }): JSX.Element {
  return (
    <Modal title={`What's new in RoadWorks ${news.version}`} onClose={onClose} className="pb-whatsnew">
      {news.sections.map((s) => (
        <section key={s.version}>
          {news.sections.length > 1 && <h3>{s.version}</h3>}
          <ul>
            {s.notes.map((n, i) => (
              <li key={i}>{inline(n)}</li>
            ))}
          </ul>
        </section>
      ))}
      <div className="pb-modal-actions">
        <button type="button" className="primary" onClick={onClose} autoFocus>
          Got it
        </button>
      </div>
    </Modal>
  )
}

/**
 * The first open's welcome tour (WELCOME.md), one feature per page. Finishing or skipping it (Skip tour, Esc, GET
 * STARTED) records this version, so from the next update on RoadWorks shows What's new instead.
 */
export function WelcomeTourDialog({ tour, onClose }: { tour: { version: string; steps: WelcomeStep[] }; onClose(): void }): JSX.Element {
  const [i, setI] = useState(0)
  const step = tour.steps[i]
  const last = i === tour.steps.length - 1
  const done = useCallback((): void => {
    void useSettings
      .getState()
      .set({ lastSeenVersion: tour.version })
      .catch(() => {})
    onClose()
  }, [tour.version, onClose])
  useEffect(() => {
    const k = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      e.preventDefault()
      done()
    }
    window.addEventListener('keydown', k, true)
    return () => window.removeEventListener('keydown', k, true)
  }, [done])
  return (
    <div className="pb-tour-backdrop">
      <div className="pb-tour" role="dialog" aria-modal="true" aria-label="Welcome to RoadWorks">
        <div className="pb-tour-head">
          <span className="title">Welcome to RoadWorks</span>
          <span className="pb-tour-count mono">
            {i + 1} of {tour.steps.length}
          </span>
        </div>
        <div className="pb-tour-steps" aria-hidden="true">
          {tour.steps.map((s, n) => (
            <span key={s.heading} className={n <= i ? 'lit' : ''} />
          ))}
        </div>
        <div className="pb-tour-body">
          <h2 className="pb-headline">{step.heading}</h2>
          {step.text.map((t, n) => (
            <p key={n} className="para">
              {inline(t)}
            </p>
          ))}
        </div>
        <div className="pb-tour-actions">
          <button type="button" className="btn" onClick={done}>
            Skip tour
          </button>
          <span className="grow" />
          {i > 0 && (
            <button type="button" className="btn outline" onClick={() => setI(i - 1)}>
              Back
            </button>
          )}
          <button type="button" className="btn primary" autoFocus onClick={() => (last ? done() : setI(i + 1))}>
            {last ? 'Get started' : 'Next'}
          </button>
        </div>
      </div>
    </div>
  )
}
