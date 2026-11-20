import { useEffect, useState } from 'react'
import { ReactFlowProvider } from '@xyflow/react'
import { createWorkspaceMeta, type Board } from '@shared/model'
import { setReadOnlyStore, useWorkspace } from '../../store/workspace'
import { useSettings } from '../../store/settings'
import { Canvas } from '../../canvas/Canvas'

/** Waits for every image on the page (thumbnails, icons) and the fonts, then a frame. */
async function settled(): Promise<void> {
  await document.fonts?.ready
  for (let i = 0; i < 40; i++) {
    const imgs = [...document.images]
    if (imgs.every((im) => im.complete)) break
    await new Promise((r) => setTimeout(r, 100))
  }
  await new Promise((r) => setTimeout(r, 250))
  await new Promise((r) => requestAnimationFrame(() => r(null)))
}

/**
 * The app in a hidden window, showing one board read-only at a given viewport so main can capture
 * it for an agent's render tool. Nothing here is ever saved.
 */
export function RenderApp(): JSX.Element | null {
  const [board, setBoard] = useState<Board | null>(null)
  useEffect(() => {
    setReadOnlyStore(true)
    document.documentElement.classList.add('pb-exporting', 'pb-render')
    return window.pb.render.onBoard(async ({ board: b, linked = [], archived = [], viewport }) => {
      await useSettings.getState().load().catch(() => {})
      const shown = { ...b, viewport }
      // The boards its board links open come along, so the links show their title, preview and counts.
      useWorkspace.setState({
        root: 'render',
        meta: { ...createWorkspaceMeta('render', shown.id), archived },
        boards: { ...Object.fromEntries(linked.map((x) => [x.id, x])), [shown.id]: shown },
        currentBoardId: shown.id,
        view: 'board',
        exporting: true,
        selection: [],
        strokeSelection: []
      })
      setBoard(shown)
    })
  }, [])
  useEffect(() => {
    if (!board) return
    void settled().then(() => window.pb.render.ready())
  }, [board])
  if (!board) return null
  return (
    <ReactFlowProvider>
      <div className="pb-render-stage">
        <Canvas />
      </div>
    </ReactFlowProvider>
  )
}
