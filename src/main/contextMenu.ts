import { BrowserWindow, Menu } from 'electron'

/** Cut/copy/paste and spelling suggestions for text fields (Electron has no default menu). */
export function attachEditMenu(win: BrowserWindow): void {
  win.webContents.on('context-menu', (_e, p) => {
    if (!p.isEditable && !p.selectionText) return
    const items: Electron.MenuItemConstructorOptions[] = []
    for (const s of p.dictionarySuggestions.slice(0, 5)) items.push({ label: s, click: () => win.webContents.replaceMisspelling(s) })
    if (p.misspelledWord) {
      items.push({ label: 'Add to dictionary', click: () => win.webContents.session.addWordToSpellCheckerDictionary(p.misspelledWord) })
      items.push({ type: 'separator' })
    }
    if (p.isEditable) items.push({ role: 'cut', enabled: p.editFlags.canCut }, { role: 'copy', enabled: p.editFlags.canCopy }, { role: 'paste', enabled: p.editFlags.canPaste }, { type: 'separator' }, { role: 'selectAll' })
    else items.push({ role: 'copy', enabled: p.editFlags.canCopy })
    Menu.buildFromTemplate(items).popup({ window: win })
  })
}
