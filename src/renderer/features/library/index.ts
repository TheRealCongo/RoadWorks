import { Shapes } from 'lucide-react'
import { registerSidePanel, useSidePanel } from '../../ui/sidePanels'
import { registerCommands } from '../palette/commands'
import { LibraryPanel } from './LibraryPanel'
import { installIconResolver } from './iconResolver'
import { saveSelectionToLibrary } from './saveSelection'

let done = false

export function registerLibrary(): void {
  if (done) return
  done = true
  installIconResolver()
  registerSidePanel({ id: 'library', title: 'Library', icon: Shapes, order: 10, hotkey: { key: 'i' }, Component: LibraryPanel })
  registerCommands([
    { id: 'library.open', title: 'Library: icons, glyphs and pictures', section: 'Insert', keys: 'I', keywords: 'icon glyph png svg image stamp nato symbol', run: () => useSidePanel.getState().show('library') },
    { id: 'library.saveSelection', title: 'Save selection to library', section: 'Insert', keywords: 'icon glyph export', run: () => void saveSelectionToLibrary() }
  ])
}
