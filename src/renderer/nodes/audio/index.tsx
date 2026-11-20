import { useEffect, useRef, useState } from 'react'
import { AudioLines, Play, Pause, Mic, Square, Upload } from 'lucide-react'
import type { AssetInfo } from '@shared/api'
import { registerNode } from '../registry'
import type { NodeViewProps } from '../types'
import { LiveInput } from '../../ui/LiveInput'
import { assetUrl } from '../media/assets'
import { notify } from '../../store/notices'
import '../media/style.css'
import { computePeaks } from './peaks'

interface AudioData {
  asset: AssetInfo | null
  title: string
  peaks?: number[]
  duration?: number
}

const PEAKS = 160

function fmt(s: number): string {
  if (!Number.isFinite(s)) return '0:00'
  const m = Math.floor(s / 60)
  return `${m}:${String(Math.floor(s % 60)).padStart(2, '0')}`
}

function Recorder({ onDone }: { onDone(a: AssetInfo): void }): JSX.Element {
  const [rec, setRec] = useState<MediaRecorder | null>(null)
  const [secs, setSecs] = useState(0)
  useEffect(() => {
    if (!rec) return
    const t = setInterval(() => setSecs((s) => s + 1), 1000)
    return () => clearInterval(t)
  }, [rec])
  const start = async (): Promise<void> => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      const r = new MediaRecorder(stream, { mimeType: 'audio/webm' })
      const chunks: Blob[] = []
      r.ondataavailable = (e) => chunks.push(e.data)
      r.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop())
        const blob = new Blob(chunks, { type: 'audio/webm' })
        const name = `Voice memo ${new Date().toISOString().slice(0, 16).replace('T', ' ').replace(':', '-')}.webm`
        onDone(await window.pb.asset.importBytes(new Uint8Array(await blob.arrayBuffer()), name))
      }
      r.start()
      setSecs(0)
      setRec(r)
    } catch (e) {
      notify('error', `Could not use the microphone: ${(e as Error).message}`)
    }
  }
  if (rec)
    return (
      <button className="pb-btn nodrag" onClick={() => { rec.stop(); setRec(null) }}>
        <span className="pb-audio-rec" /> {fmt(secs)} <Square size={13} /> Stop
      </button>
    )
  return (
    <button className="pb-btn nodrag" onClick={() => void start()}>
      <Mic size={14} /> Record a voice memo
    </button>
  )
}

function Waveform({ peaks, progress, onSeek }: { peaks: number[]; progress: number; onSeek(f: number): void }): JSX.Element {
  const w = peaks.length * 3
  return (
    <svg className="pb-audio-wave nodrag" viewBox={`0 0 ${w} 100`} preserveAspectRatio="none" onClick={(e) => {
      const r = (e.currentTarget as SVGElement).getBoundingClientRect()
      onSeek((e.clientX - r.left) / r.width)
    }}>
      {peaks.map((p, i) => (
        <rect key={i} x={i * 3} y={50 - Math.max(1.5, p * 48)} width={2} height={Math.max(3, p * 96)} rx={1} fill={i / peaks.length <= progress ? 'var(--pb-catMedia)' : 'var(--pb-textDim)'} opacity={i / peaks.length <= progress ? 1 : 0.55} />
      ))}
    </svg>
  )
}

function AudioView({ node, update, updateQuiet }: NodeViewProps<AudioData>): JSX.Element {
  const d = node.data
  const audio = useRef<HTMLAudioElement>(null)
  const [playing, setPlaying] = useState(false)
  const [time, setTime] = useState(0)
  const url = assetUrl(d.asset)
  useEffect(() => {
    if (!url || d.peaks) return
    let cancelled = false
    void (async () => {
      try {
        const buf = await (await fetch(url)).arrayBuffer()
        const ctx = new AudioContext()
        const decoded = await ctx.decodeAudioData(buf)
        void ctx.close()
        if (!cancelled) updateQuiet((n) => { n.data.peaks = computePeaks(decoded.getChannelData(0), PEAKS); n.data.duration = decoded.duration })
      } catch {
        if (!cancelled) updateQuiet((n) => { n.data.peaks = new Array(PEAKS).fill(0.2) })
      }
    })()
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url])
  if (!d.asset) {
    return (
      <div className="pb-audio-empty">
        <Recorder onDone={(a) => update((x) => { x.asset = a; x.title = x.title || a.name.replace(/\.webm$/, '') })} />
        <button
          className="pb-btn nodrag"
          onClick={async () => {
            const [p] = await window.pb.app.pickFiles([{ name: 'Audio', extensions: ['mp3', 'wav', 'ogg', 'm4a', 'flac', 'aac', 'opus', 'webm'] }], false)
            if (!p) return
            const [a] = await window.pb.asset.importPaths([p])
            if (a) update((x) => { x.asset = a; x.title = x.title || a.name })
          }}
        >
          <Upload size={14} /> Choose a file
        </button>
      </div>
    )
  }
  const dur = d.duration ?? audio.current?.duration ?? 0
  return (
    <div className="pb-audio">
      <audio
        ref={audio}
        src={url}
        preload="metadata"
        onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
      />
      <div className="pb-audio-row">
        <button className="pb-audio-play nodrag" aria-label={playing ? 'Pause' : 'Play'} onClick={() => (playing ? audio.current?.pause() : void audio.current?.play())}>
          {playing ? <Pause size={17} /> : <Play size={17} />}
        </button>
        <Waveform peaks={d.peaks ?? new Array(PEAKS).fill(0.05)} progress={dur ? time / dur : 0} onSeek={(f) => { if (audio.current && dur) audio.current.currentTime = f * dur }} />
      </div>
      <div className="pb-audio-meta nodrag">
        <LiveInput value={d.title} placeholder="Untitled clip" onValue={(v) => update((x) => { x.title = v }, 'title:' + node.id)} onKeyDown={(e) => e.stopPropagation()} />
        <span>
          {fmt(time)} / {fmt(dur)}
        </span>
      </div>
    </div>
  )
}

registerNode<AudioData>({
  type: 'audio',
  label: 'Audio',
  icon: AudioLines,
  category: 'media',
  description: 'An audio clip, or a voice memo you record right here.',
  defaultSize: { w: 360, h: 120 },
  minSize: { w: 220, h: 90 },
  dataVersion: 1,
  editable: false,
  createData: () => ({ asset: null, title: '' }),
  Component: AudioView,
  toText: (d) => d.title || d.asset?.name || 'Audio',
  assetRefs: (d) => (d.asset ? [d.asset.id] : []),
  dropPriority: 20,
  fromDrop: (f) => (f.asset && /^audio\//.test(f.asset.mime) ? { asset: f.asset, title: f.asset.name } : null)
})
