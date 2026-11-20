import { useEffect, useState } from 'react'
import { format } from 'date-fns'
import { AlarmClock, Clock, Flag, Hourglass, Pause, Play, RotateCcw, SkipForward, Timer, X } from 'lucide-react'
import { registerNode } from '../registry'
import { LiveInput } from '../../ui/LiveInput'
import type { NodeViewProps } from '../types'
import {
  dayOffset,
  formatDuration,
  pomodoroLeft,
  stopwatchElapsed,
  zoneLabel,
  type ClockMode,
  type PomoData,
  type StopwatchData
} from './clockMath'
import './style.css'

interface ClockData {
  title: string
  mode: ClockMode
  zones: string[]
  target?: string
  label?: string
  pomo: PomoData
  sw: StopwatchData
}

const ZONES = [
  'UTC',
  'Europe/London',
  'Europe/Berlin',
  'Europe/Paris',
  'Europe/Madrid',
  'Europe/Rome',
  'Europe/Warsaw',
  'Europe/Athens',
  'Europe/Istanbul',
  'Europe/Moscow',
  'Africa/Cairo',
  'Africa/Johannesburg',
  'Asia/Dubai',
  'Asia/Kolkata',
  'Asia/Bangkok',
  'Asia/Shanghai',
  'Asia/Hong_Kong',
  'Asia/Singapore',
  'Asia/Tokyo',
  'Asia/Seoul',
  'Australia/Perth',
  'Australia/Sydney',
  'Pacific/Auckland',
  'America/Sao_Paulo',
  'America/New_York',
  'America/Toronto',
  'America/Chicago',
  'America/Denver',
  'America/Los_Angeles',
  'America/Vancouver',
  'America/Mexico_City',
  'Pacific/Honolulu'
]

function zoneTime(zone: string, now: Date): string {
  const opts: Intl.DateTimeFormatOptions = { hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }
  const fmt =
    zone === 'local'
      ? new Intl.DateTimeFormat(undefined, opts)
      : new Intl.DateTimeFormat(undefined, { ...opts, timeZone: zone })
  return fmt.format(now)
}

function ClockView({ node, update, updateQuiet }: NodeViewProps<ClockData>): JSX.Element {
  const d = node.data
  const [tick, setTick] = useState(() => Date.now())

  const running =
    (d.mode === 'stopwatch' && !!d.sw.startedAt) || (d.mode === 'pomodoro' && !!d.pomo.endsAt)
  const needsTick = d.mode === 'clock' || d.mode === 'countdown' || running

  useEffect(() => {
    if (!needsTick) return
    const id = setInterval(() => setTick(Date.now()), 1000)
    return () => clearInterval(id)
  }, [needsTick])

  useEffect(() => {
    if (d.mode !== 'pomodoro' || !d.pomo.endsAt) return
    const end = Date.parse(d.pomo.endsAt)
    const id = setInterval(() => {
      if (Date.now() < end) return
      const ending = d.pomo.phase
      updateQuiet((n) => {
        n.data.pomo.phase = ending === 'work' ? 'break' : 'work'
        delete n.data.pomo.endsAt
        delete n.data.pomo.pausedLeftMs
      })
      // Only announce a phase that just ended, not one restored by undo or a reload long after.
      if (Date.now() - end < 15000) void window.pb.app.notify('Pomodoro', ending === 'work' ? 'Time for a break' : 'Back to work')
    }, 1000)
    return () => clearInterval(id)
  }, [d.mode, d.pomo.endsAt, d.pomo.phase, updateQuiet])

  const now = new Date(tick)
  const setMode = (m: ClockMode): void => update((x) => { x.mode = m })

  const addZone = (z: string): void => update((x) => { if (!x.zones.includes(z)) x.zones.push(z) })
  const removeZone = (z: string): void => update((x) => { x.zones = x.zones.filter((y) => y !== z) })

  const swToggle = (): void =>
    update((x) => {
      if (x.sw.startedAt) {
        x.sw.accumulatedMs = stopwatchElapsed(x.sw, Date.now())
        delete x.sw.startedAt
      } else x.sw.startedAt = new Date().toISOString()
    })
  const swLap = (): void =>
    update((x) => {
      if (x.sw.startedAt) x.sw.laps.push(stopwatchElapsed(x.sw, Date.now()))
    })
  const swReset = (): void => update((x) => { x.sw = { accumulatedMs: 0, laps: [] } })

  const pomoToggle = (): void =>
    update((x) => {
      if (x.pomo.endsAt) {
        x.pomo.pausedLeftMs = pomodoroLeft(x.pomo, Date.now())
        delete x.pomo.endsAt
      } else {
        x.pomo.endsAt = new Date(Date.now() + pomodoroLeft(x.pomo, Date.now())).toISOString()
        delete x.pomo.pausedLeftMs
      }
    })
  const pomoSkip = (): void =>
    update((x) => {
      x.pomo.phase = x.pomo.phase === 'work' ? 'break' : 'work'
      delete x.pomo.endsAt
      delete x.pomo.pausedLeftMs
    })
  const pomoReset = (): void =>
    update((x) => {
      x.pomo.phase = 'work'
      delete x.pomo.endsAt
      delete x.pomo.pausedLeftMs
    })

  const targetLocal = d.target ? format(new Date(d.target), "yyyy-MM-dd'T'HH:mm") : ''
  const remaining = d.target ? Date.parse(d.target) - now.getTime() : Number.NaN

  return (
    <div className="pb-clock">
      <div className="pb-clock-head">
        <LiveInput
          className="pb-clock-title nodrag"
          value={d.title}
          placeholder="Clock"
          onValue={(v) => update((x) => { x.title = v }, 'title:' + node.id)}
          onKeyDown={(e) => e.stopPropagation()}
        />
        <div className="pb-clock-tabs nodrag">
          <button className={d.mode === 'clock' ? 'on' : ''} title="Clock" onClick={() => setMode('clock')}>
            <Clock size={13} />
          </button>
          <button className={d.mode === 'stopwatch' ? 'on' : ''} title="Stopwatch" onClick={() => setMode('stopwatch')}>
            <Timer size={13} />
          </button>
          <button className={d.mode === 'countdown' ? 'on' : ''} title="Countdown" onClick={() => setMode('countdown')}>
            <Hourglass size={13} />
          </button>
          <button className={d.mode === 'pomodoro' ? 'on' : ''} title="Pomodoro" onClick={() => setMode('pomodoro')}>
            <AlarmClock size={13} />
          </button>
        </div>
      </div>

      <div className="pb-clock-body">
        {d.mode === 'clock' && (
          <div className="pb-clock-clock nowheel">
            {d.zones.map((z, i) => {
              const offset = dayOffset(z, now)
              return (
                <div key={z} className={`pb-clock-zone ${i === 0 ? 'first' : ''}`}>
                  <span className="pb-clock-time">{zoneTime(z, now)}</span>
                  <span className="pb-clock-zone-label">{zoneLabel(z)}</span>
                  {offset !== 0 && (
                    <span className="pb-clock-offset">
                      {offset > 0 ? '+' : ''}
                      {offset}
                    </span>
                  )}
                  <button className="pb-icon-btn nodrag" title="Remove zone" onClick={() => removeZone(z)}>
                    <X size={12} />
                  </button>
                </div>
              )
            })}
            <select
              className="pb-clock-add nodrag"
              value=""
              onChange={(e) => {
                if (e.target.value) addZone(e.target.value)
              }}
            >
              <option value="">Add zone…</option>
              {ZONES.map((z) => (
                <option key={z} value={z}>
                  {z}
                </option>
              ))}
            </select>
          </div>
        )}

        {d.mode === 'stopwatch' && (
          <div className="pb-clock-panel">
            <div className="pb-clock-big">{formatDuration(stopwatchElapsed(d.sw, now.getTime()))}</div>
            <div className="pb-clock-btns nodrag">
              <button className="pb-icon-btn" title={d.sw.startedAt ? 'Pause' : 'Start'} onClick={swToggle}>
                {d.sw.startedAt ? <Pause size={15} /> : <Play size={15} />}
              </button>
              <button className="pb-icon-btn" title="Lap" disabled={!d.sw.startedAt} onClick={swLap}>
                <Flag size={15} />
              </button>
              <button className="pb-icon-btn" title="Reset" onClick={swReset}>
                <RotateCcw size={15} />
              </button>
            </div>
            {d.sw.laps.length > 0 && (
              <div className="pb-clock-laps nowheel">
                {[...d.sw.laps].reverse().map((lap, i) => (
                  <div key={d.sw.laps.length - i} className="pb-clock-lap">
                    <span>Lap {d.sw.laps.length - i}</span>
                    <span>{formatDuration(lap)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {d.mode === 'countdown' && (
          <div className="pb-clock-panel">
            <input
              className="nodrag"
              type="datetime-local"
              value={targetLocal}
              onChange={(e) =>
                update((x) => {
                  if (e.target.value) x.target = new Date(e.target.value).toISOString()
                  else delete x.target
                })
              }
            />
            <LiveInput
              className="pb-clock-label nodrag"
              value={d.label ?? ''}
              placeholder="Label"
              onValue={(v) => update((x) => { x.label = v || undefined }, 'label:' + node.id)}
            />
            <div className="pb-clock-big">
              {Number.isNaN(remaining) ? '—' : remaining <= 0 ? 'Started' : formatDuration(remaining)}
            </div>
          </div>
        )}

        {d.mode === 'pomodoro' && (
          <div className="pb-clock-panel">
            <div className="pb-clock-phase">
              {d.pomo.phase === 'work' ? 'Work' : 'Break'}
              <span className="pb-clock-meta">
                {d.pomo.workMin}m work · {d.pomo.breakMin}m break
              </span>
            </div>
            <div className="pb-clock-big">{formatDuration(pomodoroLeft(d.pomo, now.getTime()))}</div>
            <div className="pb-clock-btns nodrag">
              <button className="pb-icon-btn" title={d.pomo.endsAt ? 'Pause' : 'Start'} onClick={pomoToggle}>
                {d.pomo.endsAt ? <Pause size={15} /> : <Play size={15} />}
              </button>
              <button className="pb-icon-btn" title="Skip phase" onClick={pomoSkip}>
                <SkipForward size={15} />
              </button>
              <button className="pb-icon-btn" title="Reset" onClick={pomoReset}>
                <RotateCcw size={15} />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

registerNode<ClockData>({
  type: 'clock',
  label: 'Clock',
  icon: Clock,
  category: 'tasks',
  description: 'Clock with time zones, stopwatch, countdown and pomodoro timer.',
  defaultSize: { w: 280, h: 220 },
  minSize: { w: 200, h: 140 },
  dataVersion: 1,
  editable: false,
  createData: () => ({
    title: '',
    mode: 'clock',
    zones: ['local', 'UTC'],
    pomo: { workMin: 25, breakMin: 5, phase: 'work' },
    sw: { accumulatedMs: 0, laps: [] }
  }),
  Component: ClockView,
  toText: (d) => [d.title || 'Clock', d.label].filter(Boolean).join('\n')
})
