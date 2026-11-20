import type { MenuItem } from '../../ui/Menu'
import type { SortKey } from '@shared/arrange'
import { runAlign, runArrange, runDistribute, runTidy, SORT_LABELS } from './arrangeActions'
import {
  AlignStartVertical, AlignCenterVertical, AlignEndVertical, AlignStartHorizontal, AlignCenterHorizontal, AlignEndHorizontal,
  AlignHorizontalSpaceAround, AlignVerticalSpaceAround, LayoutGrid, Rows3, Columns3, Package, Workflow, ArrowDownWideNarrow, Sparkles, FolderTree
} from 'lucide-react'

const SORT_KEYS: SortKey[] = ['type', 'color', 'tag', 'status', 'due', 'priority', 'title']
const FRAME_KEYS: SortKey[] = ['type', 'tag', 'status', 'color']

/** The full Arrange submenu: used by the pane and selection context menus and the Ctrl+Shift+L popover. */
export function arrangeMenuItems(): MenuItem[] {
  return [
    { label: 'Grid', icon: <LayoutGrid size={14} />, run: () => runArrange({ mode: 'grid' }) },
    { label: 'Row', icon: <Columns3 size={14} />, run: () => runArrange({ mode: 'row' }) },
    { label: 'Column', icon: <Rows3 size={14} />, run: () => runArrange({ mode: 'column' }) },
    { label: 'Pack tightly', icon: <Package size={14} />, run: () => runArrange({ mode: 'pack' }) },
    { label: 'Flow left to right', icon: <Workflow size={14} />, run: () => runArrange({ mode: 'flow', direction: 'LR' }) },
    { label: 'Flow top to bottom', icon: <Workflow size={14} className="pb-rot90" />, run: () => runArrange({ mode: 'flow', direction: 'TB' }) },
    { separator: true },
    {
      label: 'Sort by',
      icon: <ArrowDownWideNarrow size={14} />,
      submenu: SORT_KEYS.map((k) => ({ label: cap(SORT_LABELS[k]), run: () => runArrange({ mode: 'sort', sortBy: k }) }))
    },
    {
      label: 'Sort into frames by',
      icon: <FolderTree size={14} />,
      submenu: FRAME_KEYS.map((k) => ({ label: cap(SORT_LABELS[k]), run: () => runArrange({ mode: 'sort', sortBy: k, groupFrames: true }) }))
    },
    { label: 'Tidy up', icon: <Sparkles size={14} />, run: runTidy },
    { separator: true },
    { label: 'Align', submenu: alignItems() },
    {
      label: 'Distribute',
      submenu: [
        { label: 'Horizontally', icon: <AlignHorizontalSpaceAround size={14} />, run: () => runDistribute('h') },
        { label: 'Vertically', icon: <AlignVerticalSpaceAround size={14} />, run: () => runDistribute('v') }
      ]
    }
  ]
}

export function alignItems(): MenuItem[] {
  return [
    { label: 'Left', icon: <AlignStartVertical size={14} />, run: () => runAlign('left') },
    { label: 'Center', icon: <AlignCenterVertical size={14} />, run: () => runAlign('center') },
    { label: 'Right', icon: <AlignEndVertical size={14} />, run: () => runAlign('right') },
    { label: 'Top', icon: <AlignStartHorizontal size={14} />, run: () => runAlign('top') },
    { label: 'Middle', icon: <AlignCenterHorizontal size={14} />, run: () => runAlign('middle') },
    { label: 'Bottom', icon: <AlignEndHorizontal size={14} />, run: () => runAlign('bottom') }
  ]
}

function cap(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1)
}
