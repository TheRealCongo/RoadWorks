import type { EdgeRecord, NodeRecord } from '@shared/model'
import { allNodeDefs, CATEGORY_LABELS, getNodeDef } from '../nodes/registry'
import type { MenuItem } from '../ui/Menu'
import {
  addBoardPortal,
  addNodeOfType,
  deleteEdges,
  deleteSelection,
  duplicateSelection,
  fitAll,
  openNode,
  selectAll,
  setColor,
  toggleLock,
  ungroupSelection,
  updateEdge,
  wrapSelection,
  zOrder
} from './actions'
import { copySelection } from './clipboard'
import { placeText } from './drop'
import { useWorkspace } from '../store/workspace'
import { promptText } from '../ui/dialogs'
import { Copy, CopyPlus, Group, Frame, Lock, Trash2, ArrowUpToLine, ArrowDownToLine, Pencil, Ungroup, Plus, ClipboardPaste, Maximize, LayoutGrid, LayoutDashboard } from 'lucide-react'
import { arrangeMenuItems } from '../features/arrange/arrangeMenu'

export const NODE_COLORS = ['#e5605a', '#e9a23b', '#f2c14e', '#5fbf8a', '#4fb3c9', '#6f8fe8', '#b27ae0', '#93a0ad']

export function ColorRow({ onPick, current }: { onPick: (c: string | undefined) => void; current?: string }): JSX.Element {
  return (
    <div className="pb-swatches">
      <button className={`pb-swatch none ${!current ? 'on' : ''}`} title="No color" onClick={() => onPick(undefined)} />
      {NODE_COLORS.map((c) => (
        <button key={c} className={`pb-swatch ${current === c ? 'on' : ''}`} style={{ background: c }} title={c} onClick={() => onPick(c)} />
      ))}
    </div>
  )
}

export function addSubmenu(at: { x: number; y: number }): MenuItem[] {
  const cats = Object.keys(CATEGORY_LABELS) as (keyof typeof CATEGORY_LABELS)[]
  return cats
    .map((cat) => {
      const defs = allNodeDefs().filter((d) => d.category === cat && !d.hidden)
      if (defs.length === 0) return null
      return {
        label: CATEGORY_LABELS[cat],
        submenu: defs.map((d) => ({ label: d.label, icon: <d.icon size={14} />, run: () => addNodeOfType(d.type, at) }))
      } as MenuItem
    })
    .filter(Boolean) as MenuItem[]
}

export function paneMenu(at: { x: number; y: number }): MenuItem[] {
  return [
    { label: 'Add', icon: <Plus size={14} />, submenu: addSubmenu(at) },
    { label: 'New board here', icon: <LayoutGrid size={14} />, run: () => addBoardPortal('New board', at) },
    { label: 'Frame', icon: <Frame size={14} />, run: () => addNodeOfType('frame', at) },
    { separator: true },
    {
      label: 'Paste',
      icon: <ClipboardPaste size={14} />,
      keys: 'Ctrl+V',
      run: () => void navigator.clipboard.readText().then((t) => placeText(t, at))
    },
    { label: 'Select all', keys: 'Ctrl+A', run: selectAll },
    { label: 'Fit everything', icon: <Maximize size={14} />, keys: '1', run: fitAll },
    { label: 'Arrange board', icon: <LayoutDashboard size={14} />, keys: 'Ctrl+Shift+L', submenu: arrangeMenuItems() }
  ]
}

export function nodeMenu(n: NodeRecord, selectionCount: number): MenuItem[] {
  const def = getNodeDef(n.type)
  const items: MenuItem[] = []
  if (def && (def.FocusEditor || def.editable !== false || n.type === 'board')) {
    items.push({ label: n.type === 'board' ? 'Open board' : def.FocusEditor ? 'Open' : 'Edit', icon: <Pencil size={14} />, keys: 'Enter', run: () => openNode(n) })
  }
  items.push(
    { label: 'Duplicate', icon: <CopyPlus size={14} />, keys: 'Ctrl+D', run: duplicateSelection },
    { label: 'Copy', icon: <Copy size={14} />, keys: 'Ctrl+C', run: () => void copySelection() },
    { separator: true },
    { render: (close) => <ColorRow current={n.color} onPick={(c) => { setColor(c); close() }} /> },
    { separator: true },
    { label: 'Bring to front', icon: <ArrowUpToLine size={14} />, keys: ']', run: () => zOrder('front') },
    { label: 'Send to back', icon: <ArrowDownToLine size={14} />, keys: '[', run: () => zOrder('back') },
    { label: n.locked ? 'Unlock' : 'Lock', icon: <Lock size={14} />, keys: 'Ctrl+L', run: toggleLock }
  )
  if (selectionCount > 1) items.push({ label: 'Group', icon: <Group size={14} />, keys: 'Ctrl+G', run: () => wrapSelection('group') })
  items.push({ label: 'Put in a frame', icon: <Frame size={14} />, keys: 'Ctrl+Shift+F', run: () => wrapSelection('frame') })
  if (n.type === 'group') items.push({ label: 'Ungroup', icon: <Ungroup size={14} />, keys: 'Ctrl+Shift+G', run: ungroupSelection })
  if (selectionCount > 1 || n.type === 'frame') items.push({ label: 'Arrange', icon: <LayoutDashboard size={14} />, keys: 'Ctrl+Shift+L', submenu: arrangeMenuItems() })
  items.push({ separator: true }, { label: 'Delete', icon: <Trash2 size={14} />, keys: 'Del', danger: true, run: deleteSelection })
  return items
}

export function edgeMenu(e: EdgeRecord): MenuItem[] {
  const set = (fn: (x: EdgeRecord) => void) => () => updateEdge(e.id, fn)
  return [
    {
      label: e.label ? 'Edit label' : 'Add label',
      icon: <Pencil size={14} />,
      run: async () => {
        const v = await promptText(e.label ? 'Edit label' : 'Add label', { value: e.label ?? '', placeholder: 'e.g. depends on' })
        if (v !== null) updateEdge(e.id, (x) => {
          if (v.trim()) x.label = v.trim()
          else delete x.label
        })
      }
    },
    {
      label: 'Line',
      submenu: (['solid', 'dashed', 'dotted'] as const).map((l) => ({ label: l[0].toUpperCase() + l.slice(1), checked: e.style.line === l, run: set((x) => { x.style.line = l }) }))
    },
    {
      label: 'Arrows',
      submenu: [
        { label: 'None', checked: e.style.arrow === 'none', run: set((x) => { x.style.arrow = 'none' }) },
        { label: 'At the end', checked: e.style.arrow === 'end', run: set((x) => { x.style.arrow = 'end' }) },
        { label: 'Both ends', checked: e.style.arrow === 'both', run: set((x) => { x.style.arrow = 'both' }) }
      ]
    },
    {
      label: 'Shape',
      submenu: [
        { label: 'Curved', checked: e.style.curve === 'bezier', run: set((x) => { x.style.curve = 'bezier' }) },
        { label: 'Straight', checked: e.style.curve === 'straight', run: set((x) => { x.style.curve = 'straight' }) },
        { label: 'Right angles', checked: e.style.curve === 'step', run: set((x) => { x.style.curve = 'step' }) }
      ]
    },
    {
      label: 'Thickness',
      submenu: ([1, 2, 3] as const).map((w) => ({ label: ['Thin', 'Medium', 'Thick'][w - 1], checked: e.style.width === w, run: set((x) => { x.style.width = w }) }))
    },
    { render: (close) => <ColorRow current={e.style.color} onPick={(c) => { updateEdge(e.id, (x) => { if (c) x.style.color = c; else delete x.style.color }); close() }} /> },
    { label: 'Reverse direction', run: set((x) => { const f = x.from; x.from = x.to; x.to = f }) },
    { separator: true },
    { label: 'Delete connection', icon: <Trash2 size={14} />, danger: true, run: () => deleteEdges([e.id]) }
  ]
}

export function selectionMenu(): MenuItem[] {
  const s = useWorkspace.getState()
  const b = s.currentBoardId ? s.boards[s.currentBoardId] : null
  const first = b?.nodes.find((n) => n.id === s.selection[0])
  return first ? nodeMenu(first, s.selection.length) : []
}
