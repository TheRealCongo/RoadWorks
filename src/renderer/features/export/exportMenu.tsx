import type { MenuItem } from '../../ui/Menu'
import { exportMarkdown, exportPng } from './exporters'
import { usePdfDialog } from './PdfDialog'
import { exportBoardPackage, saveBoardAsTemplate } from '../templates/packages'
import { useWorkspace } from '../../store/workspace'
import { Image, FileText, FileDown, Package, LayoutTemplate, BoxSelect } from 'lucide-react'

export function exportMenuItems(): MenuItem[] {
  const s = useWorkspace.getState()
  const b = s.currentBoardId ? s.boards[s.currentBoardId] : null
  const frames = b?.nodes.filter((n) => n.type === 'frame') ?? []
  return [
    { label: 'Board as image (PNG)', icon: <Image size={14} />, run: () => void exportPng('board') },
    { label: 'Selection as image', icon: <BoxSelect size={14} />, disabled: s.selection.length === 0, run: () => void exportPng('selection') },
    ...(frames.length
      ? [{ label: 'Frame as image', icon: <Image size={14} />, submenu: frames.map((f) => ({ label: (f.data as { title?: string }).title || 'Frame', run: () => void exportPng('frame', f.id) })) }]
      : []),
    { label: 'PDF…', icon: <FileDown size={14} />, run: () => usePdfDialog.getState().show() },
    { label: 'Markdown', icon: <FileText size={14} />, run: () => void exportMarkdown() },
    { separator: true },
    { label: 'Board package…', icon: <Package size={14} />, run: () => void exportBoardPackage() },
    { label: 'Save as template…', icon: <LayoutTemplate size={14} />, run: () => void saveBoardAsTemplate() }
  ]
}
