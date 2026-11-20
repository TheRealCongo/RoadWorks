import { registerCommands, type Command } from '../palette/commands'
import { useWorkspace } from '../../store/workspace'
import type { SortKey } from '@shared/arrange'
import { runAlign, runArrange, runDistribute, runTidy, SORT_LABELS } from './arrangeActions'
import { useArrangePopover } from './ArrangePopover'
import { startSmartFrames } from './smartFrames'
import { LayoutGrid } from 'lucide-react'

const onBoard = (): boolean => useWorkspace.getState().view === 'board' && !!useWorkspace.getState().currentBoardId
const SECTION = 'Arrange'

export function registerArrange(): void {
  const sortKeys: SortKey[] = ['type', 'color', 'tag', 'status', 'due', 'priority', 'title']
  const cmds: Command[] = [
    { id: 'arrange.menu', title: 'Arrange…', section: SECTION, keys: 'Ctrl+Shift+L', icon: <LayoutGrid size={15} />, when: onBoard, run: () => useArrangePopover.getState().show() },
    { id: 'arrange.grid', title: 'Arrange as grid', section: SECTION, when: onBoard, run: () => runArrange({ mode: 'grid' }) },
    { id: 'arrange.row', title: 'Arrange as row', section: SECTION, when: onBoard, run: () => runArrange({ mode: 'row' }) },
    { id: 'arrange.column', title: 'Arrange as column', section: SECTION, when: onBoard, run: () => runArrange({ mode: 'column' }) },
    { id: 'arrange.pack', title: 'Arrange as pack', section: SECTION, keywords: 'compact masonry', when: onBoard, run: () => runArrange({ mode: 'pack' }) },
    { id: 'arrange.flowLR', title: 'Flow layout (left to right)', section: SECTION, keywords: 'graph tree dagre', when: onBoard, run: () => runArrange({ mode: 'flow', direction: 'LR' }) },
    { id: 'arrange.flowTB', title: 'Flow layout (top to bottom)', section: SECTION, keywords: 'graph tree dagre', when: onBoard, run: () => runArrange({ mode: 'flow', direction: 'TB' }) },
    ...sortKeys.map((k) => ({ id: `arrange.sort.${k}`, title: `Sort by ${SORT_LABELS[k]}`, section: SECTION, keywords: 'auto sort order', when: onBoard, run: () => runArrange({ mode: 'sort', sortBy: k }) })),
    ...(['type', 'tag', 'status', 'color'] as SortKey[]).map((k) => ({
      id: `arrange.frames.${k}`,
      title: `Sort into frames by ${SORT_LABELS[k]}`,
      section: SECTION,
      keywords: 'group auto sort bins',
      when: onBoard,
      run: () => runArrange({ mode: 'sort', sortBy: k, groupFrames: true })
    })),
    { id: 'arrange.tidy', title: 'Tidy up', section: SECTION, keywords: 'snap clean straighten', when: onBoard, run: runTidy },
    ...(['left', 'center', 'right', 'top', 'middle', 'bottom'] as const).map((h) => ({ id: `arrange.align.${h}`, title: `Align ${h}`, section: SECTION, when: onBoard, run: () => runAlign(h) })),
    { id: 'arrange.distribute.h', title: 'Distribute horizontally', section: SECTION, when: onBoard, run: () => runDistribute('h') },
    { id: 'arrange.distribute.v', title: 'Distribute vertically', section: SECTION, when: onBoard, run: () => runDistribute('v') }
  ]
  registerCommands(cmds)
  startSmartFrames()
}
