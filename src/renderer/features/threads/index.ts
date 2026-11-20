import { MessagesSquare } from 'lucide-react'
import { registerSidePanel } from '../../ui/sidePanels'
import { registerCanvasLayer } from '../../canvas/layers'
import { registerCommands } from '../palette/commands'
import { useSidePanel } from '../../ui/sidePanels'
import { useWorkspace } from '../../store/workspace'
import { CommentToolLayer, ThreadPins, ThreadPopover } from './CanvasLayers'
import { ThreadsPanel } from './ThreadsPanel'
import { loadReadState } from './state'

let registered = false

export function registerThreads(): void {
  if (registered) return
  registered = true
  registerSidePanel({ id: 'threads', title: 'Comments', icon: MessagesSquare, order: 20, hotkey: { key: 'm', ctrl: true, shift: true }, Component: ThreadsPanel })
  registerCanvasLayer({ id: 'thread-pins', order: 20, space: 'flow', Component: ThreadPins })
  registerCanvasLayer({ id: 'comment-tool', order: 30, space: 'screen', Component: CommentToolLayer })
  registerCanvasLayer({ id: 'thread-popover', order: 40, space: 'screen', Component: ThreadPopover })
  registerCommands([
    {
      id: 'threads.panel',
      title: 'Comments',
      section: 'Board',
      keys: 'Ctrl+Shift+M',
      keywords: 'threads discussion review',
      run: () => useSidePanel.getState().toggle('threads')
    },
    {
      id: 'threads.new',
      title: 'Add a comment',
      section: 'Board',
      keys: 'C',
      when: () => useWorkspace.getState().view === 'board',
      run: () => useWorkspace.getState().setTool('comment')
    }
  ])
  void loadReadState()
}
