/**
 * The CANVAS pane: its head carries back/forward, the board path (double-click the current board to rename it),
 * find on board, search everything and the board tools; its body is the tool strip, the canvas and the zoom bar.
 */
import { ArrowLeft, ArrowRight, Search, Presentation, ChevronRight, Globe } from 'lucide-react'
import { useState } from 'react'
import { useWorkspace, boardPath } from '../store/workspace'
import { usePalette } from '../features/palette/Palette'
import { promptText } from './dialogs'
import { runCommand } from '../features/palette/commands'
import { ContextMenu, type MenuState } from './Menu'
import { exportMenuItems } from '../features/export/exportMenu'
import { useBrowserPanel } from '../features/browser/BrowserPanel'
import { SidePanelButtons } from './sidePanels'
import { ToolRail } from './ToolRail'
import { FocusOverlay } from './FocusOverlay'
import { Canvas } from '../canvas/Canvas'

function CanvasHead(): JSX.Element {
  const boards = useWorkspace((s) => s.boards)
  const current = useWorkspace((s) => s.currentBoardId)
  const canBack = useWorkspace((s) => s.navBack.length > 0)
  const canFwd = useWorkspace((s) => s.navFwd.length > 0)
  const filter = useWorkspace((s) => s.searchFilter)
  const browser = useBrowserPanel((s) => s.open)
  const [menu, setMenu] = useState<MenuState | null>(null)
  const path = current ? boardPath(boards, current) : []
  const s = useWorkspace.getState
  return (
    <div className="pane-head pb-canvas-head">
      <span className="title">Canvas</span>
      <button className="pb-icon-btn" disabled={!canBack} title="Back (Alt+Left)" aria-label="Back" onClick={() => s().back()}>
        <ArrowLeft size={15} />
      </button>
      <button className="pb-icon-btn" disabled={!canFwd} title="Forward (Alt+Right)" aria-label="Forward" onClick={() => s().forward()}>
        <ArrowRight size={15} />
      </button>
      <nav className="pb-crumbs" aria-label="Board path">
        {path.map((b, i) => {
          const last = i === path.length - 1
          return (
            <span key={b.id} className="pb-crumb-wrap">
              {i > 0 && <ChevronRight size={12} className="pb-crumb-sep" />}
              <button
                className={`pb-crumb ${last ? 'current' : ''}`}
                title={last ? 'Double-click to rename' : b.title}
                onClick={() => !last && s().navigate(b.id)}
                onDoubleClick={async () => {
                  if (!last) return
                  const v = await promptText('Rename board', { value: b.title })
                  if (v && v.trim()) s().change(b.id, (d) => { d.title = v.trim() })
                }}
              >
                {b.title || 'Untitled'}
              </button>
            </span>
          )
        })}
      </nav>
      <span className="grow" />
      <label className={`searchbox narrow pb-filter ${filter ? 'active' : ''}`}>
        <Search size={13} className="glyph" />
        <input
          id="pb-board-filter"
          className="field"
          placeholder="Find on board"
          title="Find on board (Ctrl+F)"
          value={filter}
          onChange={(e) => s().setSearchFilter(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              s().setSearchFilter('')
              ;(e.target as HTMLInputElement).blur()
            }
            if (e.key === 'Enter') usePalette.getState().show(filter)
            e.stopPropagation()
          }}
        />
      </label>
      <span className="headtools">
        <button className="findbtn" title="Search everything (Ctrl+K)" onClick={() => usePalette.getState().show()}>
          <Search size={14} />
          <span className="lbl">Search everything</span>
          <kbd>Ctrl K</kbd>
        </button>
        <SidePanelButtons />
        <button className={`pb-icon-btn ${browser ? 'on' : ''}`} title="Side browser" aria-label="Side browser" aria-pressed={browser} onClick={() => runCommand('browser.panel')}>
          <Globe size={16} />
        </button>
        <button className="pb-icon-btn" title="Present frames" aria-label="Present frames" onClick={() => runCommand('board.present')}>
          <Presentation size={16} />
        </button>
      </span>
      <button className="btn sm outline" title="Export this board" onClick={(e) => setMenu({ x: e.clientX - 160, y: e.clientY + 14, items: exportMenuItems() })}>
        Export
      </button>
      <ContextMenu menu={menu} onClose={() => setMenu(null)} />
    </div>
  )
}

/** Hidden from the toolbar, the canvas stays mounted (out of sight), so board commands and shortcuts keep a canvas. */
export function CanvasPane({ hidden }: { hidden: boolean }): JSX.Element {
  return (
    <section className="pane grow pb-canvas-pane" data-pane="canvas" aria-label="Canvas" hidden={hidden}>
      <CanvasHead />
      <div className="pane-body pb-stage">
        <ToolRail />
        <Canvas />
        <FocusOverlay />
      </div>
    </section>
  )
}
