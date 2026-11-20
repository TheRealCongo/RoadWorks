import { newId } from '@shared/ids'
import { formatTimestamp, parseTimestamp } from '@shared/video'
import { Bookmark as BookmarkIcon, Link2, Plus, Trash2 } from 'lucide-react'
import { LiveInput } from '../../ui/LiveInput'
import { notify } from '../../store/notices'
import type { PlayerControl } from './player'

export interface Bookmark {
  id: string
  t: number
  label: string
}

/** A list of timestamps for a video. Shared by video links and local video nodes. */
export function Bookmarks({
  bookmarks,
  update,
  control,
  openAt,
  linkFor
}: {
  bookmarks: Bookmark[]
  update(fn: (list: Bookmark[]) => void, mergeKey?: string): void
  /** The live player, if one is showing. */
  control: () => PlayerControl | null
  /** Opens the player at a time (when it isn't showing yet). */
  openAt(t: number): void
  /** Public URL that opens the video at t, when the provider has one. */
  linkFor?(t: number): string | null
}): JSX.Element {
  const sorted = [...bookmarks].sort((a, b) => a.t - b.t)
  return (
    <div className="pb-bookmarks nodrag nowheel">
      <div className="pb-bookmarks-head">
        <BookmarkIcon size={13} />
        <span>Bookmarks</span>
        <button
          className="pb-icon-btn"
          title="Bookmark the current time"
          onClick={(e) => {
            e.stopPropagation()
            const t = Math.round(control()?.currentTime() ?? 0)
            update((list) => {
              list.push({ id: newId(), t, label: `At ${formatTimestamp(t)}` })
            })
          }}
        >
          <Plus size={14} />
        </button>
      </div>
      {sorted.length === 0 ? (
        <p className="pb-bookmarks-empty">Play the video and press + to bookmark a moment.</p>
      ) : (
        <ul>
          {sorted.map((b) => (
            <li key={b.id}>
              <button
                className="pb-bookmark-time"
                title="Jump here"
                onClick={(e) => {
                  e.stopPropagation()
                  const c = control()
                  if (c) c.seek(b.t)
                  else openAt(b.t)
                }}
              >
                {formatTimestamp(b.t)}
              </button>
              <LiveInput
                className="pb-bookmark-label"
                value={b.label}
                onValue={(v) => update((list) => {
                  const x = list.find((y) => y.id === b.id)
                  if (x) x.label = v
                }, 'bm-label:' + b.id)}
              />
              <TimeField
                t={b.t}
                onCommit={(t) => update((list) => {
                  const x = list.find((y) => y.id === b.id)
                  if (x) x.t = t
                })}
              />
              {linkFor && linkFor(b.t) && (
                <button
                  className="pb-icon-btn"
                  title="Copy a link to this moment"
                  onClick={(e) => {
                    e.stopPropagation()
                    void navigator.clipboard.writeText(linkFor(b.t)!)
                    notify('ok', 'Timestamp link copied.')
                  }}
                >
                  <Link2 size={13} />
                </button>
              )}
              <button
                className="pb-icon-btn"
                title="Delete bookmark"
                onClick={(e) => {
                  e.stopPropagation()
                  update((list) => {
                    const i = list.findIndex((y) => y.id === b.id)
                    if (i >= 0) list.splice(i, 1)
                  })
                }}
              >
                <Trash2 size={13} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/** Edits a time on Enter or blur (not per keystroke, so the list doesn't re-sort under the cursor). */
function TimeField({ t, onCommit }: { t: number; onCommit(t: number): void }): JSX.Element {
  return (
    <input
      key={t}
      className="pb-bookmark-edit-time"
      defaultValue={formatTimestamp(t)}
      title="Edit the time (1:30, 90, 1h2m3s)"
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.key === 'Enter') e.currentTarget.blur()
        if (e.key === 'Escape') {
          e.currentTarget.value = formatTimestamp(t)
          e.currentTarget.blur()
        }
      }}
      onBlur={(e) => {
        const v = parseTimestamp(e.currentTarget.value)
        if (v === null) e.currentTarget.value = formatTimestamp(t)
        else if (v !== t) onCommit(v)
      }}
    />
  )
}
