import { useEffect, useState } from 'react'
import { FolderPlus, FolderOpen, Clock, AlertTriangle } from 'lucide-react'
import { useSettings } from '../store/settings'
import { useWorkspace } from '../store/workspace'
import { confirmDialog, promptText } from './dialogs'

export async function createWorkspaceFlow(): Promise<void> {
  // Installed by BaseWorks: only a name; the workspace gets its own folder in BaseWorks' RoadWorks folder.
  const data = await window.pb.app.dataFolder()
  if (data) {
    const name = await promptText('Name the workspace', { placeholder: 'e.g. My mod, Release plan, My plans', okLabel: 'Create workspace', label: `It gets its own folder in ${data}` })
    if (!name || !name.trim()) return
    await useWorkspace.getState().createInDataFolder(name.trim())
    await useSettings.getState().load()
    return
  }
  const dir = await window.pb.app.pickFolder('Choose an empty folder for the new workspace')
  if (!dir) return
  const name = await promptText('Name the workspace', { placeholder: 'e.g. My mod, Release plan, My plans', okLabel: 'Create workspace', value: dir.split(/[\\/]/).pop() ?? '' })
  if (!name || !name.trim()) return
  try {
    await useWorkspace.getState().openWorkspace(dir, { name: name.trim() })
  } catch (e) {
    if (!/already has a workspace/.test(String((e as Error).message))) throw e
    if (await confirmDialog('That folder already has a workspace', { body: 'RoadWorks will not replace it. Open the existing workspace instead?', okLabel: 'Open it' })) {
      await useWorkspace.getState().openWorkspace(dir)
    } else return
  }
  await useSettings.getState().load()
}

export async function openWorkspaceFlow(): Promise<void> {
  const dir = await window.pb.app.pickFolder('Choose a workspace folder (it contains workspace.json)', true)
  if (!dir) return
  await useWorkspace.getState().openWorkspace(dir)
  await useSettings.getState().load()
}

export function Welcome({ error }: { error?: string | null }): JSX.Element {
  const recent = useSettings((s) => s.settings.recent)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(error ?? null)
  const [version, setVersion] = useState('')
  const [dataFolder, setDataFolder] = useState<string | null>(null)
  useEffect(() => {
    void window.pb.app.version().then(setVersion)
    void window.pb.app.dataFolder().then(setDataFolder)
  }, [])
  const run = async (fn: () => Promise<void>): Promise<void> => {
    setBusy(true)
    setErr(null)
    try {
      await fn()
    } catch (e) {
      setErr((e as Error).message.replace(/^Error invoking remote method '[^']+': (Error: )?/, ''))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="pb-welcome">
      <div className="pb-welcome-grid" aria-hidden />
      <div className="pb-welcome-card">
        <div className="pb-welcome-mark" aria-hidden>
          <span />
          <span />
          <span />
        </div>
        <h1>RoadWorks</h1>
        <p className="pb-welcome-lede">
          Plan mods, ops and your week on one canvas. A workspace is a folder on your PC, so it works with OneDrive or git.
        </p>
        <div className="pb-welcome-actions">
          <button className="pb-btn primary big" disabled={busy} onClick={() => void run(createWorkspaceFlow)}>
            <FolderPlus size={18} /> Create a workspace
          </button>
          <button className="pb-btn big" disabled={busy} onClick={() => void run(openWorkspaceFlow)}>
            <FolderOpen size={18} /> Open a workspace
          </button>
        </div>
        {dataFolder && <div className="pb-welcome-where">New workspaces go in {dataFolder}</div>}
        {err && (
          <div className="pb-welcome-err">
            <AlertTriangle size={15} /> {err}
          </div>
        )}
        {recent.length > 0 && (
          <div className="pb-welcome-recent">
            <h2>Recent</h2>
            {recent.map((r) => (
              <button key={r} disabled={busy} onClick={() => void run(() => useWorkspace.getState().openWorkspace(r).then(() => useSettings.getState().load()))}>
                <Clock size={14} />
                <span className="name">{r.split(/[\\/]/).filter(Boolean).pop()}</span>
                <span className="path">{r}</span>
              </button>
            ))}
          </div>
        )}
        <div className="pb-welcome-foot">Version {version}</div>
      </div>
    </div>
  )
}
